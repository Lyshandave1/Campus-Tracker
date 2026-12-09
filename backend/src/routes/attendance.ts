import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { pool } from "../db/index.js";
import { requireAuth } from "../lib/auth.js";
import { emitPortalEvent } from "../lib/events.js";
import { formatStudentRow } from "../lib/mappers.js";
import { createRateLimiter } from "../lib/rateLimit.js";

const scanPayloadSchema = z
  .object({
    rfidUid: z.string().trim().max(64).optional(),
    scanCode: z.string().trim().max(64).optional(),
  })
  .transform((data) => ({
    rawCode: data.scanCode ?? data.rfidUid ?? "",
  }))
  .refine((data) => data.rawCode.length >= 3, {
    message: "Scanned ID code must be at least 3 characters.",
  });

interface StudentRow {
  id: number;
  rfid_uid: string | null;
  student_number: string;
  full_name: string;
  course: string;
  year_level: string;
  section: string;
  photo_url: string | null;
  enrollment_status: string;
}

interface AttendanceLogRow {
  id: number;
  scan_type: "TIME_IN" | "TIME_OUT";
  attendance_status: string;
  recorded_at: string;
  seconds_since_scan: number;
}

const COOLDOWN_CACHE_TTL_MS = 30_000;
let cachedCooldown: { value: number; expiresAt: number } | null = null;

export function invalidateCooldownCache(): void {
  cachedCooldown = null;
}

async function getCooldownSeconds(): Promise<number> {
  if (cachedCooldown && cachedCooldown.expiresAt > Date.now()) {
    return cachedCooldown.value;
  }

  const dbRes = await pool.query<{ value: string }>(
    "SELECT value FROM system_settings WHERE key = 'cooldown_seconds' LIMIT 1"
  );
  const raw =
    dbRes.rows[0]?.value !== undefined
      ? dbRes.rows[0].value
      : process.env.COOLDOWN_SECONDS;

  if (raw === undefined || raw.trim() === "") {
    throw new Error(
      "Missing cooldown_seconds setting in database and COOLDOWN_SECONDS in .env."
    );
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(
      `Invalid cooldown_seconds value: "${raw}". Must be a non-negative number.`
    );
  }

  cachedCooldown = {
    value: parsed,
    expiresAt: Date.now() + COOLDOWN_CACHE_TTL_MS,
  };
  return parsed;
}

const scanRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 120,
  keyPrefix: "attendance-scan",
  message: "Too many scans received. Please pause briefly and try again.",
});

export const attendanceRouter = Router();

attendanceRouter.post(
  "/scan",
  scanRateLimiter,
  async (req: Request, res: Response) => {
    const parsed = scanPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: "INVALID_UID",
        error: "Invalid ID Scan",
        message: parsed.error.issues[0].message,
      });
      return;
    }

    const normalizedCode = parsed.data.rawCode.replace(/\s+/g, "").toUpperCase();

    let cooldownSeconds: number;
    try {
      cooldownSeconds = await getCooldownSeconds();
    } catch (error) {
      console.error("[CampusTrack] Error reading cooldown setting:", error);
      res.status(500).json({
        code: "SERVER_ERROR",
        error: "Configuration Error",
        message: "Unable to load scanner cooldown configuration right now.",
      });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // Lock the student row to serialize concurrent taps for the same student
      const studentResult = await client.query<StudentRow>(
        `
        SELECT
          id,
          rfid_uid,
          student_number,
          full_name,
          course,
          year_level,
          section,
          photo_url,
          enrollment_status
        FROM students
        WHERE UPPER(rfid_uid) = $1
           OR UPPER(student_number) = $1
           OR REPLACE(UPPER(student_number), '-', '') = REPLACE($1, '-', '')
        LIMIT 1
        FOR UPDATE;
        `,
        [normalizedCode]
      );

      const student = studentResult.rows[0];
      if (!student) {
        await client.query("ROLLBACK");
        res.status(404).json({
          code: "UNREGISTERED_UID",
          error: "Unregistered Student ID",
          rfidUid: normalizedCode,
          message:
            "This ID barcode or RFID UID is not registered to any student in PostgreSQL.",
        });
        return;
      }

      if (student.enrollment_status.toLowerCase() !== "enrolled") {
        await client.query("ROLLBACK");
        res.status(403).json({
          code: "INACTIVE_STUDENT",
          error: "Student Not Enrolled",
          rfidUid: normalizedCode,
          message: `Student ${student.full_name} is marked "${student.enrollment_status}" and cannot record attendance.`,
        });
        return;
      }

      const todayLogsResult = await client.query<AttendanceLogRow>(
        `
        SELECT
          id,
          scan_type,
          attendance_status,
          recorded_at,
          EXTRACT(EPOCH FROM (NOW() - recorded_at))::double precision AS seconds_since_scan
        FROM attendance_logs
        WHERE student_id = $1
          AND attendance_date = CURRENT_DATE
        ORDER BY recorded_at ASC;
        `,
        [student.id]
      );

      const todayLogs = todayLogsResult.rows;
      const firstLog = todayLogs[0];
      const latestLog = todayLogs[todayLogs.length - 1];

      if (!latestLog) {
        const insertedResult = await client.query<{
          id: number;
          scan_type: "TIME_IN";
          attendance_status: string;
          recorded_at: string;
        }>(
          `
          INSERT INTO attendance_logs (
            student_id,
            rfid_uid,
            attendance_date,
            scan_type,
            attendance_status
          )
          VALUES ($1, $2, CURRENT_DATE, 'TIME_IN', 'Time-In')
          RETURNING id, scan_type, attendance_status, recorded_at;
          `,
          [student.id, student.rfid_uid]
        );

        const inserted = insertedResult.rows[0];
        await client.query("COMMIT");
        emitPortalEvent("attendance");

        res.status(200).json({
          student: formatStudentRow(student),
          attendance: {
            logId: inserted.id,
            scanType: inserted.scan_type,
            attendanceStatus: inserted.attendance_status,
            recordedAt: inserted.recorded_at,
            timeIn: inserted.recorded_at,
            timeOut: null,
            isCooldownDuplicate: false,
            alreadyCompleted: false,
            message: "Attendance recorded — Time-In (Present).",
          },
        });
        return;
      }

      if (latestLog.seconds_since_scan < cooldownSeconds) {
        const timeOutLog = todayLogs.find(
          (log) => log.scan_type === "TIME_OUT"
        );
        await client.query("COMMIT");

        res.status(200).json({
          student: formatStudentRow(student),
          attendance: {
            logId: latestLog.id,
            scanType: latestLog.scan_type,
            attendanceStatus: latestLog.attendance_status,
            recordedAt: latestLog.recorded_at,
            timeIn: firstLog.recorded_at,
            timeOut: timeOutLog ? timeOutLog.recorded_at : null,
            isCooldownDuplicate: true,
            alreadyCompleted: Boolean(timeOutLog),
            message: `ID already scanned ${Math.max(
              1,
              Math.floor(latestLog.seconds_since_scan)
            )}s ago. Duplicate scan ignored.`,
          },
        });
        return;
      }

      const existingTimeOut = todayLogs.find(
        (log) => log.scan_type === "TIME_OUT"
      );
      if (!existingTimeOut) {
        const insertedResult = await client.query<{
          id: number;
          scan_type: "TIME_OUT";
          attendance_status: string;
          recorded_at: string;
        }>(
          `
          INSERT INTO attendance_logs (
            student_id,
            rfid_uid,
            attendance_date,
            scan_type,
            attendance_status
          )
          VALUES ($1, $2, CURRENT_DATE, 'TIME_OUT', 'Time-Out')
          RETURNING id, scan_type, attendance_status, recorded_at;
          `,
          [student.id, student.rfid_uid]
        );

        const inserted = insertedResult.rows[0];
        await client.query("COMMIT");
        emitPortalEvent("attendance");

        res.status(200).json({
          student: formatStudentRow(student),
          attendance: {
            logId: inserted.id,
            scanType: inserted.scan_type,
            attendanceStatus: inserted.attendance_status,
            recordedAt: inserted.recorded_at,
            timeIn: firstLog.recorded_at,
            timeOut: inserted.recorded_at,
            isCooldownDuplicate: false,
            alreadyCompleted: false,
            message: "Time-Out recorded successfully.",
          },
        });
        return;
      }

      await client.query("COMMIT");

      res.status(200).json({
        student: formatStudentRow(student),
        attendance: {
          logId: existingTimeOut.id,
          scanType: "TIME_OUT",
          attendanceStatus: "Attendance Completed",
          recordedAt: existingTimeOut.recorded_at,
          timeIn: firstLog.recorded_at,
          timeOut: existingTimeOut.recorded_at,
          isCooldownDuplicate: false,
          alreadyCompleted: true,
          message: "Time-In and Time-Out already recorded for today.",
        },
      });
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("[CampusTrack] Error processing ID scan:", error);
      res.status(500).json({
        code: "SERVER_ERROR",
        error: "Database Error",
        message: "Unable to record attendance right now. Please try again.",
      });
    } finally {
      client.release();
    }
  }
);

// OWASP A01: Protect student masterlist PII behind authentication
attendanceRouter.get(
  "/cards",
  requireAuth(["admin", "teacher"]),
  async (_req: Request, res: Response) => {
    try {
      const result = await pool.query<StudentRow>(
        `
        SELECT
          id,
          rfid_uid,
          student_number,
          full_name,
          course,
          year_level,
          section,
          photo_url,
          enrollment_status
        FROM students
        ORDER BY id ASC;
        `
      );

      const cards = result.rows.map(formatStudentRow);
      res.status(200).json({ cards });
    } catch (error) {
      console.error("[CampusTrack] Failed to load student records:", error);
      res.status(500).json({
        code: "SERVER_ERROR",
        error: "Database Error",
        message: "Unable to retrieve registered student records.",
      });
    }
  }
);
