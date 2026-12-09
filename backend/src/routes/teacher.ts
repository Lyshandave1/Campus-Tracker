import { Router, type Response } from "express";
import { z } from "zod";
import { pool } from "../db/index.js";
import { requireAuth, type AuthenticatedRequest } from "../lib/auth.js";
import { emitPortalEvent } from "../lib/events.js";
import {
  formatAssignmentRow,
  formatAttendanceSummaryRow,
  formatLocalDate,
  formatStudentRow,
} from "../lib/mappers.js";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const manualStatusSchema = z.object({
  assignmentId: z.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status: z.enum(["Present", "Late", "Excused", "Absent"]),
});

export const teacherRouter = Router();
teacherRouter.use(requireAuth(["teacher"]));

async function getOwnedAssignment(teacherId: number, assignmentId: number) {
  const res = await pool.query<{
    id: number;
    course: string;
    year_level: string;
    section: string;
    subject: string;
  }>(
    `
    SELECT id, course, year_level, section, subject
    FROM teacher_assignments
    WHERE id = $1 AND teacher_id = $2
    LIMIT 1
    `,
    [assignmentId, teacherId]
  );
  return res.rows[0] ?? null;
}

teacherRouter.get(
  "/classes",
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const result = await pool.query<{
        id: number;
        course: string;
        year_level: string;
        section: string;
        subject: string;
      }>(
        `
        SELECT id, course, year_level, section, subject
        FROM teacher_assignments
        WHERE teacher_id = $1
        ORDER BY course ASC, year_level ASC, section ASC, subject ASC
        `,
        [req.user!.id]
      );

      res.status(200).json({
        classes: result.rows.map(formatAssignmentRow),
      });
    } catch (error) {
      console.error("[CampusTrack] Teacher classes error:", error);
      res.status(500).json({ error: "Failed to load assigned classes." });
    }
  }
);

teacherRouter.get(
  "/roster",
  async (req: AuthenticatedRequest, res: Response) => {
    const assignmentId = Number(req.query.assignmentId);
    if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
      res.status(400).json({ error: "Valid assignmentId is required." });
      return;
    }

    try {
      const assignment = await getOwnedAssignment(req.user!.id, assignmentId);
      if (!assignment) {
        res.status(404).json({ error: "Assigned section not found." });
        return;
      }

      const studentsRes = await pool.query<{
        id: number;
        student_number: string;
        full_name: string;
        course: string;
        year_level: string;
        section: string;
        photo_url: string | null;
        enrollment_status: string;
      }>(
        `
        SELECT id, student_number, full_name, course, year_level, section, photo_url, enrollment_status
        FROM students
        WHERE LOWER(TRIM(course)) = LOWER(TRIM($1))
          AND LOWER(TRIM(year_level)) = LOWER(TRIM($2))
          AND LOWER(TRIM(section)) = LOWER(TRIM($3))
        ORDER BY full_name ASC
        `,
        [assignment.course, assignment.year_level, assignment.section]
      );

      res.status(200).json({
        assignment: formatAssignmentRow(assignment),
        students: studentsRes.rows.map(formatStudentRow),
      });
    } catch (error) {
      console.error("[CampusTrack] Teacher roster error:", error);
      res.status(500).json({ error: "Failed to load section roster." });
    }
  }
);

teacherRouter.get(
  "/attendance",
  async (req: AuthenticatedRequest, res: Response) => {
    const assignmentId = Number(req.query.assignmentId);
    if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
      res.status(400).json({ error: "Valid assignmentId is required." });
      return;
    }

    const from = typeof req.query.from === "string" ? req.query.from.trim() : undefined;
    const to = typeof req.query.to === "string" ? req.query.to.trim() : undefined;
    const date = typeof req.query.date === "string" ? req.query.date.trim() : undefined;

    if ((from && !DATE_PATTERN.test(from)) || (to && !DATE_PATTERN.test(to)) || (date && !DATE_PATTERN.test(date))) {
      res.status(400).json({ error: "Invalid date format. Use YYYY-MM-DD." });
      return;
    }
    if ((from && !to) || (!from && to)) {
      res.status(400).json({ error: "Both from and to dates are required for history." });
      return;
    }

    try {
      const assignment = await getOwnedAssignment(req.user!.id, assignmentId);
      if (!assignment) {
        res.status(404).json({ error: "Assigned section not found." });
        return;
      }

      if (from && to) {
        const historyRes = await pool.query<{
          attendance_date: string;
          student_id: number;
          student_number: string;
          full_name: string;
          time_in: string | null;
          time_out: string | null;
          status: string;
        }>(
          `
          SELECT
            TO_CHAR(l.attendance_date, 'YYYY-MM-DD') AS attendance_date,
            s.id AS student_id,
            s.student_number,
            s.full_name,
            MIN(l.recorded_at) FILTER (WHERE l.scan_type = 'TIME_IN' AND l.attendance_status NOT IN ('Absent', 'Excused')) AS time_in,
            MAX(l.recorded_at) FILTER (WHERE l.scan_type = 'TIME_OUT') AS time_out,
            COALESCE(
              (ARRAY_AGG(l.attendance_status ORDER BY l.recorded_at DESC))[1],
              'Present'
            ) AS status
          FROM attendance_logs l
          JOIN students s ON s.id = l.student_id
          WHERE LOWER(TRIM(s.course)) = LOWER(TRIM($1))
            AND LOWER(TRIM(s.year_level)) = LOWER(TRIM($2))
            AND LOWER(TRIM(s.section)) = LOWER(TRIM($3))
            AND l.attendance_date BETWEEN $4::date AND $5::date
          GROUP BY l.attendance_date, s.id, s.student_number, s.full_name
          ORDER BY l.attendance_date DESC, s.full_name ASC
          `,
          [assignment.course, assignment.year_level, assignment.section, from, to]
        );

        res.status(200).json({
          mode: "history",
          records: historyRes.rows.map(formatAttendanceSummaryRow),
        });
        return;
      }

      const targetDate = date || formatLocalDate();

      const dailyRes = await pool.query<{
        student_id: number;
        student_number: string;
        full_name: string;
        photo_url: string | null;
        time_in: string | null;
        time_out: string | null;
        status: string | null;
      }>(
        `
        SELECT
          s.id AS student_id,
          s.student_number,
          s.full_name,
          s.photo_url,
          MIN(l.recorded_at) FILTER (WHERE l.scan_type = 'TIME_IN' AND l.attendance_status NOT IN ('Absent', 'Excused')) AS time_in,
          MAX(l.recorded_at) FILTER (WHERE l.scan_type = 'TIME_OUT') AS time_out,
          (ARRAY_AGG(l.attendance_status ORDER BY l.recorded_at DESC))[1] AS status
        FROM students s
        LEFT JOIN attendance_logs l
          ON l.student_id = s.id
          AND l.attendance_date = $4::date
        WHERE LOWER(TRIM(s.course)) = LOWER(TRIM($1))
          AND LOWER(TRIM(s.year_level)) = LOWER(TRIM($2))
          AND LOWER(TRIM(s.section)) = LOWER(TRIM($3))
          AND LOWER(TRIM(s.enrollment_status)) = 'enrolled'
        GROUP BY s.id, s.student_number, s.full_name, s.photo_url
        ORDER BY s.full_name ASC
        `,
        [assignment.course, assignment.year_level, assignment.section, targetDate]
      );

      res.status(200).json({
        mode: "daily",
        date: targetDate,
        records: dailyRes.rows.map((row) => ({
          date: targetDate,
          studentId: row.student_id,
          studentNumber: row.student_number,
          fullName: row.full_name,
          photoUrl: row.photo_url,
          timeIn: row.time_in,
          timeOut: row.time_out,
          status: row.status ?? "Not Yet Scanned",
        })),
      });
    } catch (error) {
      console.error("[CampusTrack] Teacher attendance error:", error);
      res.status(500).json({ error: "Failed to load class attendance." });
    }
  }
);

teacherRouter.patch(
  "/attendance/:studentId",
  async (req: AuthenticatedRequest, res: Response) => {
    const studentId = Number(req.params.studentId);
    if (!Number.isInteger(studentId) || studentId <= 0) {
      res.status(400).json({ error: "Invalid studentId." });
      return;
    }

    const parsed = manualStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0].message });
      return;
    }

    const targetDate = parsed.data.date || formatLocalDate();

    try {
      const assignment = await getOwnedAssignment(
        req.user!.id,
        parsed.data.assignmentId
      );
      if (!assignment) {
        res.status(404).json({ error: "Assigned section not found." });
        return;
      }

      const studentRes = await pool.query<{ id: number; rfid_uid: string | null }>(
        `
        SELECT id, rfid_uid
        FROM students
        WHERE id = $1
          AND LOWER(TRIM(course)) = LOWER(TRIM($2))
          AND LOWER(TRIM(year_level)) = LOWER(TRIM($3))
          AND LOWER(TRIM(section)) = LOWER(TRIM($4))
        LIMIT 1
        `,
        [studentId, assignment.course, assignment.year_level, assignment.section]
      );

      if ((studentRes.rowCount ?? 0) === 0) {
        res.status(404).json({ error: "Student not in this assigned section." });
        return;
      }

      const existingLog = await pool.query<{ id: number }>(
        `
        SELECT id
        FROM attendance_logs
        WHERE student_id = $1 AND attendance_date = $2::date
        ORDER BY recorded_at DESC
        LIMIT 1
        `,
        [studentId, targetDate]
      );

      if ((existingLog.rowCount ?? 0) > 0) {
        await pool.query(
          "UPDATE attendance_logs SET attendance_status = $1 WHERE id = $2",
          [parsed.data.status, existingLog.rows[0].id]
        );
      } else {
        await pool.query(
          `
          INSERT INTO attendance_logs (student_id, rfid_uid, attendance_date, scan_type, attendance_status)
          VALUES ($1, $2, $3::date, 'TIME_IN', $4)
          `,
          [studentId, studentRes.rows[0].rfid_uid, targetDate, parsed.data.status]
        );
      }

      emitPortalEvent("attendance");

      res.status(200).json({
        studentId,
        date: targetDate,
        status: parsed.data.status,
      });
    } catch (error) {
      console.error("[CampusTrack] Teacher manual status update error:", error);
      res.status(500).json({ error: "Failed to update attendance status." });
    }
  }
);
