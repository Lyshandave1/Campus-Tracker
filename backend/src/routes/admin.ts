import { Router, type Response } from "express";
import { z } from "zod";
import { pool } from "../db/index.js";
import { logSecurityEvent } from "../lib/auditLog.js";
import {
  hashPassword,
  requireAuth,
  type AuthenticatedRequest,
} from "../lib/auth.js";
import { emitPortalEvent } from "../lib/events.js";
import {
  formatAssignmentRow,
  formatAttendanceSummaryRow,
  formatLocalDate,
  formatStudentRow,
} from "../lib/mappers.js";
import {
  escapeLikePattern,
  isValidPhotoUrl,
  strongPasswordSchema,
} from "../lib/security.js";
import { invalidateCooldownCache } from "./attendance.js";

const COURSE_ABBREVIATIONS: Record<string, string> = {
  "BACHELOR OF SCIENCE IN COMPUTER SCIENCE": "BSCS",
  "BACHELOR OF SCIENCE IN INFORMATION TECHNOLOGY": "BSIT",
  "BACHELOR OF SCIENCE IN INFORMATION SYSTEMS": "BSIS",
  "BACHELOR OF SCIENCE IN COMPUTER ENGINEERING": "BSCpE",
  "BACHELOR OF SCIENCE IN ENTERTAINMENT AND MULTIMEDIA COMPUTING": "BSEMC",
  "BACHELOR OF SCIENCE IN BUSINESS ADMINISTRATION": "BSBA",
  "BACHELOR OF SCIENCE IN ACCOUNTANCY": "BSA",
  "BACHELOR OF SCIENCE IN HOSPITALITY MANAGEMENT": "BSHM",
  "BACHELOR OF SCIENCE IN TOURISM MANAGEMENT": "BSTM",
  "BACHELOR OF SCIENCE IN OFFICE ADMINISTRATION": "BSOA",
  "BACHELOR OF SCIENCE IN CRIMINOLOGY": "BSCrim",
  "BACHELOR OF SCIENCE IN PSYCHOLOGY": "BSPsych",
  "BACHELOR OF SCIENCE IN NURSING": "BSN",
  "BACHELOR OF ELEMENTARY EDUCATION": "BEEd",
  "BACHELOR OF SECONDARY EDUCATION": "BSEd",
  "ASSOCIATE IN COMPUTER TECHNOLOGY": "ACT",
};

function normalizeCourseShort(course: string): string {
  const cleaned = course.trim();
  if (!cleaned) return "";
  const normalized = cleaned.toUpperCase().replace(/\s+/g, " ");
  if (COURSE_ABBREVIATIONS[normalized]) {
    return COURSE_ABBREVIATIONS[normalized];
  }
  const bsMatch = normalized.match(/^BACHELOR OF SCIENCE IN (.+)$/);
  if (bsMatch) {
    const initials = bsMatch[1]
      .split(/\s+/)
      .filter((w) => w && !["OF", "AND", "IN", "THE"].includes(w))
      .map((w) => w[0])
      .join("");
    if (initials.length >= 2 && initials.length <= 5) {
      return `BS${initials}`;
    }
  }
  return cleaned;
}

const studentInputSchema = z.object({
  studentNumber: z.string().trim().min(2).max(50),
  fullName: z.string().trim().min(2).max(250),
  course: z.string().trim().min(2).max(150).transform(normalizeCourseShort),
  yearLevel: z.string().trim().min(1).max(50),
  section: z.string().trim().min(1).max(50),
  rfidUid: z.string().trim().max(64).nullable().optional(),
  photoUrl: z
    .string()
    .trim()
    .max(500)
    .refine((val) => !val || isValidPhotoUrl(val), "Invalid photo URL.")
    .nullable()
    .optional(),
  enrollmentStatus: z.preprocess(
    (val) => (typeof val === "string" ? val.trim().toLowerCase() : val),
    z.enum(["enrolled", "inactive", "graduated"]).optional()
  ),
});

const importStudentsSchema = z.object({
  students: z
    .array(
      z.object({
        studentNumber: z.string().trim().min(2).max(50),
        fullName: z.string().trim().min(2).max(250),
        course: z.string().trim().min(2).max(150).transform(normalizeCourseShort),
        yearLevel: z.string().trim().min(1).max(50),
        section: z.string().trim().min(1).max(50),
      })
    )
    .min(1, "Provide at least one student row to import.")
    .max(2000),
});

const assignmentSchema = z.object({
  course: z.string().trim().min(1).max(150).transform(normalizeCourseShort),
  yearLevel: z.string().trim().min(1).max(50),
  section: z.string().trim().min(1).max(50),
  subject: z.string().trim().max(150).default(""),
});

const createTeacherSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  fullName: z.string().trim().min(2, "Full name is required.").max(200),
  department: z.string().trim().min(1, "Department is required.").max(120),
  password: strongPasswordSchema,
  assignments: z.array(assignmentSchema).default([]),
});

const updateTeacherSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  fullName: z.string().trim().min(2, "Full name is required.").max(200),
  department: z.string().trim().min(1, "Department is required.").max(120),
  accountStatus: z.enum(["active", "disabled"]).default("active"),
  assignments: z.array(assignmentSchema).default([]),
});

export const adminRouter = Router();
adminRouter.use(requireAuth(["admin"]));

// ---------------------------------------------------------------------------
// Students CRUD
// ---------------------------------------------------------------------------
adminRouter.get("/students", async (req, res: Response) => {
  const search =
    typeof req.query.search === "string"
      ? req.query.search.trim().slice(0, 100)
      : "";

  try {
    const params: string[] = [];
    let whereClause = "";
    if (search) {
      params.push(`%${escapeLikePattern(search)}%`);
      whereClause = `WHERE student_number ILIKE $1 ESCAPE '\\' OR full_name ILIKE $1 ESCAPE '\\' OR course ILIKE $1 ESCAPE '\\' OR section ILIKE $1 ESCAPE '\\'`;
    }

    const result = await pool.query<{
      id: number;
      rfid_uid: string | null;
      student_number: string;
      full_name: string;
      course: string;
      year_level: string;
      section: string;
      photo_url: string | null;
      enrollment_status: string;
    }>(
      `
      SELECT id, rfid_uid, student_number, full_name, course, year_level, section, photo_url, enrollment_status
      FROM students
      ${whereClause}
      ORDER BY full_name ASC
      `,
      params
    );

    res.status(200).json({
      students: result.rows.map(formatStudentRow),
    });
  } catch (error) {
    console.error("[CampusTrack] Admin list students error:", error);
    res.status(500).json({ error: "Failed to load students." });
  }
});

adminRouter.post("/students/import", async (req, res: Response) => {
  const parsed = importStudentsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  // Deduplicate by studentNumber (last row wins) so batched ON CONFLICT never collides
  const dedupedMap = new Map<string, (typeof parsed.data.students)[number]>();
  for (const s of parsed.data.students) {
    dedupedMap.set(s.studentNumber, s);
  }
  const uniqueStudents = Array.from(dedupedMap.values());

  const BATCH_SIZE = 100;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (let i = 0; i < uniqueStudents.length; i += BATCH_SIZE) {
      const batch = uniqueStudents.slice(i, i + BATCH_SIZE);
      const values: string[] = [];
      const placeholders: string[] = [];
      batch.forEach((s, idx) => {
        const base = idx * 5;
        placeholders.push(
          `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, 'enrolled')`
        );
        values.push(
          s.studentNumber,
          s.fullName,
          s.course,
          s.yearLevel,
          s.section
        );
      });

      await client.query(
        `
        INSERT INTO students (
          student_number, full_name, course, year_level, section, enrollment_status
        )
        VALUES ${placeholders.join(", ")}
        ON CONFLICT (student_number) DO UPDATE SET
          full_name = EXCLUDED.full_name,
          course = EXCLUDED.course,
          year_level = EXCLUDED.year_level,
          section = EXCLUDED.section,
          updated_at = NOW()
        `,
        values
      );
    }
    await client.query("COMMIT");
    emitPortalEvent("students");
    res.status(200).json({ importedCount: uniqueStudents.length });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("[CampusTrack] Admin import students error:", error);
    res.status(500).json({ error: "Failed to import students." });
  } finally {
    client.release();
  }
});

adminRouter.post("/students", async (req, res: Response) => {
  const parsed = studentInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const d = parsed.data;
  try {
    const result = await pool.query<{
      id: number;
      rfid_uid: string | null;
      student_number: string;
      full_name: string;
      course: string;
      year_level: string;
      section: string;
      photo_url: string | null;
      enrollment_status: string;
    }>(
      `
      INSERT INTO students (
        student_number, full_name, course, year_level, section, rfid_uid, photo_url, enrollment_status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING id, rfid_uid, student_number, full_name, course, year_level, section, photo_url, enrollment_status
      `,
      [
        d.studentNumber,
        d.fullName,
        d.course,
        d.yearLevel,
        d.section,
        d.rfidUid ? d.rfidUid : null,
        d.photoUrl ? d.photoUrl : null,
        d.enrollmentStatus ?? "enrolled",
      ]
    );

    emitPortalEvent("students");
    res.status(201).json({
      student: formatStudentRow(result.rows[0]),
    });
  } catch (error) {
    const pgErr = error as { code?: string };
    if (pgErr.code === "23505") {
      res.status(409).json({
        error: "Student Number or RFID UID is already registered.",
      });
      return;
    }
    console.error("[CampusTrack] Admin create student error:", error);
    res.status(500).json({ error: "Failed to create student." });
  }
});

adminRouter.patch("/students/:id", async (req, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid student id." });
    return;
  }

  const parsed = studentInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const d = parsed.data;
  try {
    const result = await pool.query<{
      id: number;
      rfid_uid: string | null;
      student_number: string;
      full_name: string;
      course: string;
      year_level: string;
      section: string;
      photo_url: string | null;
      enrollment_status: string;
    }>(
      `
      UPDATE students
      SET
        student_number = $1,
        full_name = $2,
        course = $3,
        year_level = $4,
        section = $5,
        rfid_uid = $6,
        photo_url = $7,
        enrollment_status = $8,
        updated_at = NOW()
      WHERE id = $9
      RETURNING id, rfid_uid, student_number, full_name, course, year_level, section, photo_url, enrollment_status
      `,
      [
        d.studentNumber,
        d.fullName,
        d.course,
        d.yearLevel,
        d.section,
        d.rfidUid ? d.rfidUid : null,
        d.photoUrl ? d.photoUrl : null,
        d.enrollmentStatus ?? "enrolled",
        id,
      ]
    );

    if ((result.rowCount ?? 0) === 0) {
      res.status(404).json({ error: "Student not found." });
      return;
    }

    emitPortalEvent("students");
    res.status(200).json({
      student: formatStudentRow(result.rows[0]),
    });
  } catch (error) {
    const pgErr = error as { code?: string };
    if (pgErr.code === "23505") {
      res.status(409).json({
        error: "Student Number or RFID UID is already used by another student.",
      });
      return;
    }
    console.error("[CampusTrack] Admin update student error:", error);
    res.status(500).json({ error: "Failed to update student." });
  }
});

adminRouter.delete(
  "/students/:id",
  async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid student id." });
      return;
    }

    try {
      const logsCheck = await pool.query<{ id: number }>(
        "SELECT id FROM attendance_logs WHERE student_id = $1 LIMIT 1",
        [id]
      );

      if ((logsCheck.rowCount ?? 0) > 0) {
        await pool.query(
          "UPDATE students SET enrollment_status = 'inactive', updated_at = NOW() WHERE id = $1",
          [id]
        );
        emitPortalEvent("students");
        logSecurityEvent({
          eventType: "ADMIN_STUDENT_DELETED",
          req,
          actorUserId: req.user?.id,
          actorEmail: req.user?.email,
          details: { studentId: id, archived: true },
        });
        res.status(200).json({
          archived: true,
          message: "Student has attendance logs and was marked inactive.",
        });
        return;
      }

      const delRes = await pool.query("DELETE FROM students WHERE id = $1", [
        id,
      ]);
      if ((delRes.rowCount ?? 0) === 0) {
        res.status(404).json({ error: "Student not found." });
        return;
      }
      emitPortalEvent("students");
      logSecurityEvent({
        eventType: "ADMIN_STUDENT_DELETED",
        req,
        actorUserId: req.user?.id,
        actorEmail: req.user?.email,
        details: { studentId: id, archived: false },
      });
      res.status(200).json({ archived: false, message: "Student deleted." });
    } catch (error) {
      console.error("[CampusTrack] Admin delete student error:", error);
      res.status(500).json({ error: "Failed to remove student." });
    }
  }
);

// ---------------------------------------------------------------------------
// Teachers CRUD (Admin-created accounts + multi-section/subject assignments)
// ---------------------------------------------------------------------------
adminRouter.get("/teachers", async (_req, res: Response) => {
  try {
    const teachersRes = await pool.query<{
      id: number;
      email: string;
      full_name: string;
      department: string | null;
      avatar_url: string | null;
      account_status: "active" | "disabled";
      created_at: string;
    }>(
      `
      SELECT id, email, full_name, department, avatar_url, account_status, created_at
      FROM users
      WHERE role = 'teacher'
      ORDER BY full_name ASC
      `
    );

    const assignRes = await pool.query<{
      id: number;
      teacher_id: number;
      course: string;
      year_level: string;
      section: string;
      subject: string;
    }>(
      `
      SELECT id, teacher_id, course, year_level, section, subject
      FROM teacher_assignments
      ORDER BY course ASC, year_level ASC, section ASC, subject ASC
      `
    );

    const assignmentsByTeacher = new Map<
      number,
      Array<{
        id: number;
        course: string;
        yearLevel: string;
        section: string;
        subject: string;
      }>
    >();

    for (const a of assignRes.rows) {
      const list = assignmentsByTeacher.get(a.teacher_id) ?? [];
      list.push(formatAssignmentRow(a));
      assignmentsByTeacher.set(a.teacher_id, list);
    }

    res.status(200).json({
      teachers: teachersRes.rows.map((t) => ({
        id: t.id,
        email: t.email,
        fullName: t.full_name,
        department: t.department ?? "",
        avatarUrl: t.avatar_url ?? null,
        accountStatus: t.account_status,
        createdAt: t.created_at,
        assignments: assignmentsByTeacher.get(t.id) ?? [],
      })),
    });
  } catch (error) {
    console.error("[CampusTrack] Admin list teachers error:", error);
    res.status(500).json({ error: "Failed to load teachers." });
  }
});

adminRouter.post(
  "/teachers",
  async (req: AuthenticatedRequest, res: Response) => {
  const parsed = createTeacherSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const d = parsed.data;
  const normalizedEmail = d.email.toLowerCase();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const userRes = await client.query<{
      id: number;
      email: string;
      full_name: string;
      department: string | null;
      account_status: "active" | "disabled";
    }>(
      `
      INSERT INTO users (email, password_hash, full_name, role, department, account_status)
      VALUES ($1, $2, $3, 'teacher', $4, 'active')
      RETURNING id, email, full_name, department, account_status
      `,
      [normalizedEmail, hashPassword(d.password), d.fullName, d.department]
    );

    const teacher = userRes.rows[0];
    const insertedAssignments = [];

    for (const a of d.assignments) {
      const assignRes = await client.query<{
        id: number;
        course: string;
        year_level: string;
        section: string;
        subject: string;
      }>(
        `
        INSERT INTO teacher_assignments (teacher_id, course, year_level, section, subject)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (teacher_id, course, year_level, section, subject) DO NOTHING
        RETURNING id, course, year_level, section, subject
        `,
        [teacher.id, a.course, a.yearLevel, a.section, a.subject ?? ""]
      );
      if (assignRes.rows[0]) {
        insertedAssignments.push(formatAssignmentRow(assignRes.rows[0]));
      }
    }

    await client.query("COMMIT");
    emitPortalEvent("teachers");
    logSecurityEvent({
      eventType: "ADMIN_TEACHER_CREATED",
      req,
      actorUserId: req.user?.id,
      actorEmail: req.user?.email,
      details: { teacherId: teacher.id, teacherEmail: teacher.email },
    });
    res.status(201).json({
      teacher: {
        id: teacher.id,
        email: teacher.email,
        fullName: teacher.full_name,
        department: teacher.department ?? "",
        accountStatus: teacher.account_status,
        assignments: insertedAssignments,
      },
    });
  } catch (error) {
    await client.query("ROLLBACK");
    const pgErr = error as { code?: string };
    if (pgErr.code === "23505") {
      res.status(409).json({ error: "That email is already registered." });
      return;
    }
    console.error("[CampusTrack] Admin create teacher error:", error);
    res.status(500).json({ error: "Failed to create teacher account." });
  } finally {
    client.release();
  }
});

adminRouter.patch(
  "/teachers/:id",
  async (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid teacher id." });
    return;
  }

  const parsed = updateTeacherSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const d = parsed.data;
  const normalizedEmail = d.email.toLowerCase();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const versionBump = d.accountStatus === "disabled" ? 1 : 0;
    const userRes = await client.query<{
      id: number;
      email: string;
      full_name: string;
      department: string | null;
      avatar_url: string | null;
      account_status: "active" | "disabled";
    }>(
      `
      UPDATE users
      SET
        email = $1,
        full_name = $2,
        department = $3,
        account_status = $4,
        token_version = token_version + $5,
        updated_at = NOW()
      WHERE id = $6 AND role = 'teacher'
      RETURNING id, email, full_name, department, avatar_url, account_status
      `,
      [
        normalizedEmail,
        d.fullName,
        d.department,
        d.accountStatus,
        versionBump,
        id,
      ]
    );

    if ((userRes.rowCount ?? 0) === 0) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Teacher account not found." });
      return;
    }

    await client.query(
      "DELETE FROM teacher_assignments WHERE teacher_id = $1",
      [id]
    );

    const assignments = [];
    for (const a of d.assignments) {
      const assignRes = await client.query<{
        id: number;
        course: string;
        year_level: string;
        section: string;
        subject: string;
      }>(
        `
        INSERT INTO teacher_assignments (teacher_id, course, year_level, section, subject)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (teacher_id, course, year_level, section, subject) DO NOTHING
        RETURNING id, course, year_level, section, subject
        `,
        [id, a.course, a.yearLevel, a.section, a.subject ?? ""]
      );
      if (assignRes.rows[0]) {
        assignments.push(formatAssignmentRow(assignRes.rows[0]));
      }
    }

    await client.query("COMMIT");
    emitPortalEvent("teachers");
    const t = userRes.rows[0];
    logSecurityEvent({
      eventType: "ADMIN_TEACHER_UPDATED",
      req,
      actorUserId: req.user?.id,
      actorEmail: req.user?.email,
      details: { teacherId: t.id, accountStatus: t.account_status },
    });
    res.status(200).json({
      teacher: {
        id: t.id,
        email: t.email,
        fullName: t.full_name,
        department: t.department ?? "",
        avatarUrl: t.avatar_url ?? null,
        accountStatus: t.account_status,
        assignments,
      },
    });
  } catch (error) {
    await client.query("ROLLBACK");
    const pgErr = error as { code?: string };
    if (pgErr.code === "23505") {
      res.status(409).json({ error: "That email is already used by another account." });
      return;
    }
    console.error("[CampusTrack] Admin update teacher error:", error);
    res.status(500).json({ error: "Failed to update teacher account." });
  } finally {
    client.release();
  }
});

adminRouter.delete(
  "/teachers/:id",
  async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid teacher id." });
      return;
    }

    try {
      const result = await pool.query(
        "DELETE FROM users WHERE id = $1 AND role = 'teacher'",
        [id]
      );
      if ((result.rowCount ?? 0) === 0) {
        res.status(404).json({ error: "Teacher account not found." });
        return;
      }
      emitPortalEvent("teachers");
      logSecurityEvent({
        eventType: "ADMIN_TEACHER_DELETED",
        req,
        actorUserId: req.user?.id,
        actorEmail: req.user?.email,
        details: { teacherId: id },
      });
      res.status(200).json({ message: "Teacher account deleted." });
    } catch (error) {
      console.error("[CampusTrack] Admin delete teacher error:", error);
      res.status(500).json({ error: "Failed to delete teacher account." });
    }
  }
);

// ---------------------------------------------------------------------------
// School-wide Attendance Logs & Scanner Info
// ---------------------------------------------------------------------------
adminRouter.get("/attendance", async (req, res: Response) => {
  const from =
    typeof req.query.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from)
      ? req.query.from
      : formatLocalDate();
  const to =
    typeof req.query.to === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to)
      ? req.query.to
      : from;
  const course =
    typeof req.query.course === "string"
      ? req.query.course.trim().slice(0, 100)
      : "";
  const yearLevel =
    typeof req.query.yearLevel === "string"
      ? req.query.yearLevel.trim().slice(0, 100)
      : "";
  const section =
    typeof req.query.section === "string"
      ? req.query.section.trim().slice(0, 100)
      : "";
  const search =
    typeof req.query.search === "string"
      ? req.query.search.trim().slice(0, 100)
      : "";

  try {
    const params: unknown[] = [from, to];
    const conditions: string[] = ["l.attendance_date BETWEEN $1::date AND $2::date"];

    if (course) {
      const upperCourse = course.toUpperCase();
      const matchedShortCodes = Object.entries(COURSE_ABBREVIATIONS)
        .filter(([fullName]) => fullName.includes(upperCourse))
        .map(([, shortCode]) => shortCode);

      params.push(`%${escapeLikePattern(course)}%`);
      const ilikeIdx = params.length;
      if (matchedShortCodes.length > 0) {
        params.push(matchedShortCodes);
        conditions.push(
          `(s.course ILIKE $${ilikeIdx} ESCAPE '\\' OR UPPER(s.course) = ANY($${params.length}::text[]))`
        );
      } else {
        conditions.push(`s.course ILIKE $${ilikeIdx} ESCAPE '\\'`);
      }
    }
    if (yearLevel) {
      params.push(`%${escapeLikePattern(yearLevel)}%`);
      conditions.push(`s.year_level ILIKE $${params.length} ESCAPE '\\'`);
    }
    if (section) {
      params.push(`%${escapeLikePattern(section)}%`);
      conditions.push(`s.section ILIKE $${params.length} ESCAPE '\\'`);
    }
    if (search) {
      params.push(`%${escapeLikePattern(search)}%`);
      conditions.push(
        `(s.student_number ILIKE $${params.length} ESCAPE '\\' OR s.full_name ILIKE $${params.length} ESCAPE '\\')`
      );
    }

    const result = await pool.query<{
      attendance_date: string;
      student_id: number;
      student_number: string;
      full_name: string;
      course: string;
      year_level: string;
      section: string;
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
        s.course,
        s.year_level,
        s.section,
        MIN(l.recorded_at) FILTER (WHERE l.scan_type = 'TIME_IN' AND l.attendance_status NOT IN ('Absent', 'Excused')) AS time_in,
        MAX(l.recorded_at) FILTER (WHERE l.scan_type = 'TIME_OUT') AS time_out,
        COALESCE(
          (ARRAY_AGG(l.attendance_status ORDER BY l.recorded_at DESC))[1],
          'Present'
        ) AS status
      FROM attendance_logs l
      JOIN students s ON s.id = l.student_id
      WHERE ${conditions.join(" AND ")}
      GROUP BY l.attendance_date, s.id, s.student_number, s.full_name, s.course, s.year_level, s.section
      ORDER BY l.attendance_date DESC, s.full_name ASC
      LIMIT 500
      `,
      params
    );

    res.status(200).json({
      records: result.rows.map(formatAttendanceSummaryRow),
    });
  } catch (error) {
    console.error("[CampusTrack] Admin attendance logs error:", error);
    res.status(500).json({ error: "Failed to load attendance logs." });
  }
});

adminRouter.get("/settings", async (_req, res: Response) => {
  try {
    const dbRes = await pool.query<{ value: string }>(
      "SELECT value FROM system_settings WHERE key = 'cooldown_seconds' LIMIT 1"
    );
    const raw =
      dbRes.rows[0]?.value !== undefined
        ? dbRes.rows[0].value
        : process.env.COOLDOWN_SECONDS;
    const cooldownSeconds = Number(raw);
    if (!Number.isFinite(cooldownSeconds) || cooldownSeconds < 0) {
      res.status(500).json({ error: "Invalid cooldown_seconds in database." });
      return;
    }
    res.status(200).json({ cooldownSeconds });
  } catch (error) {
    console.error("[CampusTrack] Load admin settings error:", error);
    res.status(500).json({ error: "Failed to load settings." });
  }
});

const updateSettingsSchema = z.object({
  cooldownSeconds: z.number().int().min(0).max(3600),
});

adminRouter.patch(
  "/settings",
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0].message });
      return;
    }

    try {
      await pool.query(
        `
        INSERT INTO system_settings (key, value, updated_at)
        VALUES ('cooldown_seconds', $1, NOW())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
        `,
        [String(parsed.data.cooldownSeconds)]
      );
      invalidateCooldownCache();
      emitPortalEvent("settings");
      logSecurityEvent({
        eventType: "ADMIN_SETTINGS_UPDATED",
        req,
        actorUserId: req.user?.id,
        actorEmail: req.user?.email,
        details: { cooldownSeconds: parsed.data.cooldownSeconds },
      });
      res.status(200).json({ cooldownSeconds: parsed.data.cooldownSeconds });
    } catch (error) {
      console.error("[CampusTrack] Update admin settings error:", error);
      res.status(500).json({ error: "Failed to update settings." });
    }
  }
);
