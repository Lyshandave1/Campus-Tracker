import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { pool } from "../src/db/index.js";
import { initializeSchema } from "../src/db/init.js";

const app = createApp();
const TEST_UID = "TESTUID9901";
const TEST_STUDENT_NUMBER = "TEST-2026-9901";
const OCR_ONLY_STUDENT_NUMBER = "24102399";
const UNREGISTERED_UID = "UNREG9999";

describe("CampusTrack ID & RFID Attendance API", () => {
  let testStudentId: number;
  let ocrOnlyStudentId: number;

  beforeAll(async () => {
    await initializeSchema();

    await pool.query(
      "DELETE FROM attendance_logs WHERE UPPER(rfid_uid) = $1 OR student_id IN (SELECT id FROM students WHERE student_number IN ($2, $3))",
      [TEST_UID, TEST_STUDENT_NUMBER, OCR_ONLY_STUDENT_NUMBER]
    );
    await pool.query(
      "DELETE FROM students WHERE UPPER(rfid_uid) = $1 OR student_number IN ($2, $3)",
      [TEST_UID, TEST_STUDENT_NUMBER, OCR_ONLY_STUDENT_NUMBER]
    );

    const inserted = await pool.query<{ id: number }>(
      `
      INSERT INTO students (
        rfid_uid,
        student_number,
        full_name,
        course,
        year_level,
        section,
        photo_url
      )
      VALUES ($1, $2, $3, $4, $5, $6, NULL)
      RETURNING id;
      `,
      [
        TEST_UID,
        TEST_STUDENT_NUMBER,
        "Test Integration Student",
        "BS in Computer Science",
        "3rd Year",
        "BSCS-3A",
      ]
    );
    testStudentId = inserted.rows[0].id;

    const ocrInserted = await pool.query<{ id: number }>(
      `
      INSERT INTO students (
        rfid_uid,
        student_number,
        full_name,
        course,
        year_level,
        section,
        photo_url
      )
      VALUES (NULL, $1, $2, $3, $4, $5, NULL)
      RETURNING id;
      `,
      [
        OCR_ONLY_STUDENT_NUMBER,
        "OCR Student Without RFID",
        "BS in Computer Science",
        "2nd Year",
        "BSCS-2A",
      ]
    );
    ocrOnlyStudentId = ocrInserted.rows[0].id;
  });

  afterAll(async () => {
    await pool.query("DELETE FROM attendance_logs WHERE student_id = ANY($1)", [
      [testStudentId, ocrOnlyStudentId],
    ]);
    await pool.query("DELETE FROM students WHERE id = ANY($1)", [
      [testStudentId, ocrOnlyStudentId],
    ]);
    await pool.end();
  });

  it("GET /api/health confirms PostgreSQL connectivity", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.database).toBe("connected");
  });

  it("GET /api/attendance/cards requires authentication and returns database rows when signed in", async () => {
    const unauthRes = await request(app).get("/api/attendance/cards");
    expect(unauthRes.status).toBe(401);

    const adminEmail = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
    const adminPassword = process.env.INITIAL_ADMIN_PASSWORD?.trim();
    if (!adminEmail || !adminPassword) {
      throw new Error(
        "INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD must be configured in .env."
      );
    }

    const adminAgent = request.agent(app);
    const loginRes = await adminAgent
      .post("/api/auth/login")
      .send({ email: adminEmail, password: adminPassword });
    expect(loginRes.status).toBe(200);

    const res = await adminAgent.get("/api/attendance/cards");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.cards)).toBe(true);
    expect(
      res.body.cards.some(
        (c: { rfidUid: string | null }) => c.rfidUid === TEST_UID
      )
    ).toBe(true);
    expect(
      res.body.cards.some(
        (c: { studentNumber: string }) =>
          c.studentNumber === OCR_ONLY_STUDENT_NUMBER
      )
    ).toBe(true);
    expect(
      res.body.cards.some(
        (c: { rfidUid: string | null }) => c.rfidUid === "04DEADBEEF"
      )
    ).toBe(false);
  });

  it("POST /api/attendance/scan records TIME_IN on first scan and returns student profile", async () => {
    const res = await request(app)
      .post("/api/attendance/scan")
      .send({ rfidUid: TEST_UID.toLowerCase() });

    expect(res.status).toBe(200);
    expect(res.body.student).toMatchObject({
      rfidUid: TEST_UID,
      studentNumber: TEST_STUDENT_NUMBER,
      fullName: "Test Integration Student",
      course: "BS in Computer Science",
      yearLevel: "3rd Year",
      section: "BSCS-3A",
    });
    expect(res.body.attendance.scanType).toBe("TIME_IN");
    expect(res.body.attendance.attendanceStatus).toBe("Time-In");
    expect(res.body.attendance.isCooldownDuplicate).toBe(false);
  });

  it("POST /api/attendance/scan matches student_number (including without hyphens) and enforces cooldown", async () => {
    const res = await request(app)
      .post("/api/attendance/scan")
      .send({ scanCode: "TEST20269901" });

    expect(res.status).toBe(200);
    expect(res.body.student.studentNumber).toBe(TEST_STUDENT_NUMBER);
    expect(res.body.attendance.isCooldownDuplicate).toBe(true);
    expect(res.body.attendance.scanType).toBe("TIME_IN");
  });

  it("POST /api/attendance/scan records TIME_IN for a student without rfid_uid via student_number", async () => {
    const res = await request(app)
      .post("/api/attendance/scan")
      .send({ scanCode: OCR_ONLY_STUDENT_NUMBER });

    expect(res.status).toBe(200);
    expect(res.body.student.rfidUid).toBeNull();
    expect(res.body.student.studentNumber).toBe(OCR_ONLY_STUDENT_NUMBER);
    expect(res.body.attendance.scanType).toBe("TIME_IN");
    expect(res.body.attendance.attendanceStatus).toBe("Time-In");
  });

  it("POST /api/attendance/scan records TIME_OUT after cooldown elapses", async () => {
    await pool.query(
      `
      UPDATE attendance_logs
      SET recorded_at = NOW() - INTERVAL '60 seconds'
      WHERE student_id = $1
        AND attendance_date = CURRENT_DATE;
      `,
      [testStudentId]
    );

    const res = await request(app)
      .post("/api/attendance/scan")
      .send({ scanCode: TEST_STUDENT_NUMBER });

    expect(res.status).toBe(200);
    expect(res.body.attendance.scanType).toBe("TIME_OUT");
    expect(res.body.attendance.attendanceStatus).toBe("Time-Out");
    expect(res.body.attendance.isCooldownDuplicate).toBe(false);
  });

  it("POST /api/attendance/scan returns 404 for unregistered ID code", async () => {
    const res = await request(app)
      .post("/api/attendance/scan")
      .send({ scanCode: UNREGISTERED_UID });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe("UNREGISTERED_UID");
    expect(res.body.rfidUid).toBe(UNREGISTERED_UID);
  });

  it("POST /api/attendance/scan rejects inactive students with 403", async () => {
    await pool.query(
      "UPDATE students SET enrollment_status = 'inactive' WHERE id = $1",
      [ocrOnlyStudentId]
    );

    const res = await request(app)
      .post("/api/attendance/scan")
      .send({ scanCode: OCR_ONLY_STUDENT_NUMBER });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe("INACTIVE_STUDENT");

    await pool.query(
      "UPDATE students SET enrollment_status = 'enrolled' WHERE id = $1",
      [ocrOnlyStudentId]
    );
  });
});
