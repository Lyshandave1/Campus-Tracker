import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { pool } from "../src/db/index.js";
import { initializeSchema } from "../src/db/init.js";

const app = createApp();
const TEST_TEACHER_EMAIL = "portal.test.teacher@campustrack.local";
const TEST_IMPORT_STUDENT_NO = "IMP-2026-991";

function getAdminCredentials() {
  const email = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.INITIAL_ADMIN_PASSWORD?.trim();
  if (!email || !password) {
    throw new Error(
      "INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD must be set in .env to run portal tests."
    );
  }
  return { email, password };
}

describe("CampusTrack Auth, Admin & Teacher Portal API", () => {
  let createdTeacherId: number | null = null;

  beforeAll(async () => {
    await initializeSchema();
    await pool.query("DELETE FROM users WHERE LOWER(email) = $1", [
      TEST_TEACHER_EMAIL,
    ]);
    await pool.query("DELETE FROM students WHERE student_number = $1", [
      TEST_IMPORT_STUDENT_NO,
    ]);
  });

  afterAll(async () => {
    await pool.query(
      "DELETE FROM attendance_logs WHERE student_id IN (SELECT id FROM students WHERE student_number = $1)",
      [TEST_IMPORT_STUDENT_NO]
    );
    await pool.query("DELETE FROM users WHERE LOWER(email) = $1", [
      TEST_TEACHER_EMAIL,
    ]);
    await pool.query("DELETE FROM students WHERE student_number = $1", [
      TEST_IMPORT_STUDENT_NO,
    ]);
  });

  it("blocks unauthenticated access to admin and teacher endpoints", async () => {
    const adminRes = await request(app).get("/api/admin/teachers");
    expect(adminRes.status).toBe(401);

    const teacherRes = await request(app).get("/api/teacher/classes");
    expect(teacherRes.status).toBe(401);
  });

  it("allows Admin to sign in, create a multi-section Teacher, and enforce role guards", async () => {
    const adminAgent = request.agent(app);

    const loginRes = await adminAgent
      .post("/api/auth/login")
      .send(getAdminCredentials());
    expect(loginRes.status).toBe(200);

    const importRes = await adminAgent
      .post("/api/admin/students/import")
      .send({
        students: [
          {
            studentNumber: TEST_IMPORT_STUDENT_NO,
            fullName: "IMPORTED, TEST STUDENT",
            course: "BSCS",
            yearLevel: "3rd Year",
            section: "A",
          },
        ],
      });
    expect(importRes.status).toBe(200);
    expect(importRes.body.importedCount).toBe(1);
    expect(loginRes.body.user.role).toBe("admin");

    const createRes = await adminAgent.post("/api/admin/teachers").send({
      fullName: "Test Faculty Member",
      email: TEST_TEACHER_EMAIL,
      department: "Computer Studies",
      password: "TeacherPass1!",
      assignments: [
        {
          course: "Bachelor of Science in Computer Science",
          yearLevel: "3rd Year",
          section: "A",
          subject: "CS 301",
        },
        {
          course: "Bachelor of Science in Computer Science",
          yearLevel: "3rd Year",
          section: "B",
          subject: "CS 302",
        },
      ],
    });
    expect(createRes.status).toBe(201);
    expect(createRes.body.teacher.assignments).toHaveLength(2);
    createdTeacherId = createRes.body.teacher.id;

    // Sign in as the newly created Teacher
    const teacherAgent = request.agent(app);
    const teacherLogin = await teacherAgent.post("/api/auth/login").send({
      email: TEST_TEACHER_EMAIL,
      password: "TeacherPass1!",
    });
    expect(teacherLogin.status).toBe(200);
    expect(teacherLogin.body.user.role).toBe("teacher");

    // Teacher cannot access Admin endpoints
    const forbiddenRes = await teacherAgent.get("/api/admin/teachers");
    expect(forbiddenRes.status).toBe(403);

    // Teacher sees both assigned sections & subjects
    const classesRes = await teacherAgent.get("/api/teacher/classes");
    expect(classesRes.status).toBe(200);
    expect(classesRes.body.classes).toHaveLength(2);

    const firstClassId = classesRes.body.classes[0].id;
    const attendanceRes = await teacherAgent.get(
      `/api/teacher/attendance?assignmentId=${firstClassId}`
    );
    expect(attendanceRes.status).toBe(200);
    expect(Array.isArray(attendanceRes.body.records)).toBe(true);

    const invalidDateRes = await teacherAgent.get(
      `/api/teacher/attendance?assignmentId=${firstClassId}&date=not-a-date`
    );
    expect(invalidDateRes.status).toBe(400);

    // Admin can edit a student even when enrollmentStatus is capitalized ("Enrolled")
    const listStudentsRes = await adminAgent.get(
      `/api/admin/students?search=${encodeURIComponent(TEST_IMPORT_STUDENT_NO)}`
    );
    expect(listStudentsRes.status).toBe(200);
    const importedStudent = listStudentsRes.body.students[0];
    expect(importedStudent).toBeDefined();

    const patchStudentRes = await adminAgent
      .patch(`/api/admin/students/${importedStudent.id}`)
      .send({
        studentNumber: TEST_IMPORT_STUDENT_NO,
        fullName: "IMPORTED, TEST STUDENT",
        course: "Bachelor of Science in Computer Science",
        yearLevel: "3rd Year",
        section: "A",
        enrollmentStatus: "Enrolled",
      });
    expect(patchStudentRes.status).toBe(200);
    expect(patchStudentRes.body.student.enrollmentStatus).toBe("enrolled");

    // Teacher marks student Absent -> timeIn stays null in daily attendance
    const markAbsentRes = await teacherAgent
      .patch(`/api/teacher/attendance/${importedStudent.id}`)
      .send({
        assignmentId: firstClassId,
        status: "Absent",
      });
    expect(markAbsentRes.status).toBe(200);

    const updatedAttendanceRes = await teacherAgent.get(
      `/api/teacher/attendance?assignmentId=${firstClassId}`
    );
    expect(updatedAttendanceRes.status).toBe(200);
    const absentRow = updatedAttendanceRes.body.records.find(
      (r: { studentId: number }) => r.studentId === importedStudent.id
    );
    expect(absentRow?.status).toBe("Absent");
    expect(absentRow?.timeIn).toBeNull();

    // Admin attendance partial course filter matches "Computer Science"
    const adminLogsRes = await adminAgent.get(
      `/api/admin/attendance?course=${encodeURIComponent("Computer Science")}&search=${encodeURIComponent(TEST_IMPORT_STUDENT_NO)}`
    );
    expect(adminLogsRes.status).toBe(200);
    expect(adminLogsRes.body.records.length).toBeGreaterThanOrEqual(1);
  });

  it("supports forgot-password and reset-password flow with email", async () => {
    expect(createdTeacherId).not.toBeNull();

    const forgotRes = await request(app)
      .post("/api/auth/forgot-password")
      .send({ email: TEST_TEACHER_EMAIL });
    expect(forgotRes.status).toBe(200);
    expect(typeof forgotRes.body.devResetToken).toBe("string");

    const resetRes = await request(app)
      .post("/api/auth/reset-password")
      .send({
        token: forgotRes.body.devResetToken,
        newPassword: "UpdatedPass2!",
      });
    expect(resetRes.status).toBe(200);

    const reloginRes = await request(app).post("/api/auth/login").send({
      email: TEST_TEACHER_EMAIL,
      password: "UpdatedPass2!",
    });
    expect(reloginRes.status).toBe(200);
    expect(reloginRes.body.user.email).toBe(TEST_TEACHER_EMAIL);
  });

  it("reads and updates system_settings cooldownSeconds in PostgreSQL", async () => {
    const adminAgent = request.agent(app);
    const loginRes = await adminAgent
      .post("/api/auth/login")
      .send(getAdminCredentials());
    expect(loginRes.status).toBe(200);

    const initialRes = await adminAgent.get("/api/admin/settings");
    expect(initialRes.status).toBe(200);
    const originalCooldown = initialRes.body.cooldownSeconds as number;

    const patchRes = await adminAgent
      .patch("/api/admin/settings")
      .send({ cooldownSeconds: 45 });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.cooldownSeconds).toBe(45);

    const verifyRes = await adminAgent.get("/api/admin/settings");
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.cooldownSeconds).toBe(45);

    // Restore original value
    await adminAgent
      .patch("/api/admin/settings")
      .send({ cooldownSeconds: originalCooldown });
  });

  it("updates and persists current user profile and avatar via PATCH /api/auth/profile", async () => {
    const adminAgent = request.agent(app);
    const loginRes = await adminAgent
      .post("/api/auth/login")
      .send(getAdminCredentials());
    expect(loginRes.status).toBe(200);
    const originalUser = loginRes.body.user as {
      fullName: string;
      email: string;
      avatarUrl: string | null;
    };

    const sampleAvatar =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

    const patchRes = await adminAgent.patch("/api/auth/profile").send({
      fullName: "Updated Admin Name",
      email: originalUser.email,
      avatarUrl: sampleAvatar,
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.user.fullName).toBe("Updated Admin Name");
    expect(patchRes.body.user.avatarUrl).toBe(sampleAvatar);

    const meRes = await adminAgent.get("/api/auth/me");
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.fullName).toBe("Updated Admin Name");
    expect(meRes.body.user.avatarUrl).toBe(sampleAvatar);

    // Restore original profile
    const restoreRes = await adminAgent.patch("/api/auth/profile").send({
      fullName: originalUser.fullName,
      email: originalUser.email,
      avatarUrl: originalUser.avatarUrl,
    });
    expect(restoreRes.status).toBe(200);
  });
});
