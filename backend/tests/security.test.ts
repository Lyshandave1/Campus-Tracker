import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { pool } from "../src/db/index.js";
import { initializeSchema } from "../src/db/init.js";
import { resetRateLimiters } from "../src/lib/rateLimit.js";

const app = createApp();
const SEC_TEST_TEACHER_EMAIL = "owasp.sec.teacher@campustrack.local";

function getAdminCredentials() {
  const email = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.INITIAL_ADMIN_PASSWORD?.trim();
  if (!email || !password) {
    throw new Error(
      "INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD must be configured in .env."
    );
  }
  return { email, password };
}

describe("CampusTrack OWASP Top 10 Security Controls", () => {
  beforeAll(async () => {
    await initializeSchema();
    await pool.query("DELETE FROM users WHERE LOWER(email) = $1", [
      SEC_TEST_TEACHER_EMAIL,
    ]);
  });

  beforeEach(() => {
    resetRateLimiters();
  });

  afterAll(async () => {
    await pool.query("DELETE FROM users WHERE LOWER(email) = $1", [
      SEC_TEST_TEACHER_EMAIL,
    ]);
    await pool.query(
      "DELETE FROM security_audit_logs WHERE actor_email = $1",
      [SEC_TEST_TEACHER_EMAIL]
    );
  });

  it("A05: sets strict HTTP security headers and hides X-Powered-By", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["referrer-policy"]).toBe(
      "strict-origin-when-cross-origin"
    );
    expect(res.headers["content-security-policy"]).toContain(
      "frame-ancestors 'none'"
    );
  });

  it("A01: blocks unauthenticated access to /api/attendance/cards and /api/events/stream", async () => {
    const cardsRes = await request(app).get("/api/attendance/cards");
    expect(cardsRes.status).toBe(401);

    const sseRes = await request(app).get("/api/events/stream");
    expect(sseRes.status).toBe(401);
  });

  it("A01/CSRF: blocks cross-origin state-changing requests with untrusted Origin", async () => {
    const res = await request(app)
      .post("/api/auth/logout")
      .set("Origin", "https://evil.example.com");
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/cross-origin/i);
  });

  it("A03/A05: safely handles malformed JSON and malformed cookies without 500 leaks", async () => {
    const badJsonRes = await request(app)
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send('{"email": "broken');
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.body.error).toBe("Invalid JSON payload.");

    const badCookieRes = await request(app)
      .get("/api/auth/me")
      .set("Cookie", "ct_session=%E0%A4%A");
    expect(badCookieRes.status).toBe(401);
  });

  it("A03/A10: rejects dangerous javascript: photoUrl and weak passwords", async () => {
    const adminAgent = request.agent(app);
    const loginRes = await adminAgent
      .post("/api/auth/login")
      .send(getAdminCredentials());
    expect(loginRes.status).toBe(200);

    const xssPhotoRes = await adminAgent.post("/api/admin/students").send({
      studentNumber: "SEC-XSS-001",
      fullName: "Security Test Student",
      course: "BSCS",
      yearLevel: "1st Year",
      section: "A",
      photoUrl: "javascript:alert(1)",
    });
    expect(xssPhotoRes.status).toBe(400);

    const weakPwRes = await adminAgent.post("/api/admin/teachers").send({
      fullName: "Weak Password Teacher",
      email: SEC_TEST_TEACHER_EMAIL,
      department: "BSCS",
      password: "short",
      assignments: [],
    });
    expect(weakPwRes.status).toBe(400);
  });

  it("A07: revokes stolen sessions via token_version when password changes", async () => {
    const adminAgent = request.agent(app);
    await adminAgent.post("/api/auth/login").send(getAdminCredentials());

    const createRes = await adminAgent.post("/api/admin/teachers").send({
      fullName: "OWASP Session Teacher",
      email: SEC_TEST_TEACHER_EMAIL,
      department: "BSCS",
      password: "InitialPass1",
      assignments: [],
    });
    expect(createRes.status).toBe(201);

    // Two separate sessions for the same teacher
    const sessionA = request.agent(app);
    const sessionB = request.agent(app);

    expect(
      (
        await sessionA.post("/api/auth/login").send({
          email: SEC_TEST_TEACHER_EMAIL,
          password: "InitialPass1",
        })
      ).status
    ).toBe(200);

    expect(
      (
        await sessionB.post("/api/auth/login").send({
          email: SEC_TEST_TEACHER_EMAIL,
          password: "InitialPass1",
        })
      ).status
    ).toBe(200);

    // Session A changes password -> Session B must be immediately revoked
    const changeRes = await sessionA.post("/api/auth/change-password").send({
      currentPassword: "InitialPass1",
      newPassword: "UpdatedPass2",
    });
    expect(changeRes.status).toBe(200);

    // Session A gets refreshed cookie and remains valid
    expect((await sessionA.get("/api/auth/me")).status).toBe(200);

    // Session B holds old token_version and must be rejected with 401
    expect((await sessionB.get("/api/auth/me")).status).toBe(401);
  });

  it("A04: enforces per-account brute-force lockout after repeated failed logins", async () => {
    const targetEmail = "lockout.probe@campustrack.local";
    for (let i = 0; i < 5; i++) {
      const attempt = await request(app)
        .post("/api/auth/login")
        .send({ email: targetEmail, password: "WrongPassword99" });
      expect(attempt.status).toBe(401);
    }

    const lockedAttempt = await request(app)
      .post("/api/auth/login")
      .send({ email: targetEmail, password: "WrongPassword99" });
    expect(lockedAttempt.status).toBe(429);
    expect(lockedAttempt.headers["retry-after"]).toBeDefined();
  });

  it("supports 5+ isolated per-tab Bearer sessions (Admin + Teachers) without cross-tab overwrite", async () => {
    const adminCreds = getAdminCredentials();

    // Tab 1: Admin signs in with X-Tab-Session: 1
    const tab1Login = await request(app)
      .post("/api/auth/login")
      .set("X-Tab-Session", "1")
      .send(adminCreds);
    expect(tab1Login.status).toBe(200);
    expect(typeof tab1Login.body.token).toBe("string");
    const adminToken = tab1Login.body.token as string;

    // Ensure no active ct_session cookie value is issued for per-tab mode
    const rawSetCookie: unknown = tab1Login.headers["set-cookie"];
    const setCookies = Array.isArray(rawSetCookie)
      ? rawSetCookie.map(String)
      : typeof rawSetCookie === "string"
        ? [rawSetCookie]
        : [];
    expect(
      setCookies.every(
        (c) =>
          c.startsWith("ct_session=;") ||
          c.includes("Expires=Thu, 01 Jan 1970")
      )
    ).toBe(true);

    // Tabs 2-5: Concurrent teacher & admin per-tab logins
    const tab2Login = await request(app)
      .post("/api/auth/login")
      .set("X-Tab-Session", "1")
      .send({ email: SEC_TEST_TEACHER_EMAIL, password: "UpdatedPass2" });
    expect(tab2Login.status).toBe(200);
    const teacherToken1 = tab2Login.body.token as string;

    const tab3Login = await request(app)
      .post("/api/auth/login")
      .set("X-Tab-Session", "1")
      .send({ email: SEC_TEST_TEACHER_EMAIL, password: "UpdatedPass2" });
    expect(tab3Login.status).toBe(200);
    const teacherToken2 = tab3Login.body.token as string;

    const tab4Login = await request(app)
      .post("/api/auth/login")
      .set("X-Tab-Session", "1")
      .send(adminCreds);
    expect(tab4Login.status).toBe(200);
    const adminToken2 = tab4Login.body.token as string;

    const tab5Login = await request(app)
      .post("/api/auth/login")
      .set("X-Tab-Session", "1")
      .send({ email: SEC_TEST_TEACHER_EMAIL, password: "UpdatedPass2" });
    expect(tab5Login.status).toBe(200);
    const teacherToken3 = tab5Login.body.token as string;

    // All 5 tabs simultaneously resolve their own exact role without overwriting each other
    const [r1, r2, r3, r4, r5, pastedNewTab] = await Promise.all([
      request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${adminToken}`),
      request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${teacherToken1}`),
      request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${teacherToken2}`),
      request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${adminToken2}`),
      request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${teacherToken3}`),
      // Simulated pasted URL in a brand-new tab (no token, no cookie) -> must be 401
      request(app).get("/api/auth/me"),
    ]);

    expect(r1.status).toBe(200);
    expect(r1.body.user.role).toBe("admin");
    expect(r2.status).toBe(200);
    expect(r2.body.user.role).toBe("teacher");
    expect(r3.status).toBe(200);
    expect(r3.body.user.role).toBe("teacher");
    expect(r4.status).toBe(200);
    expect(r4.body.user.role).toBe("admin");
    expect(r5.status).toBe(200);
    expect(r5.body.user.role).toBe("teacher");
    expect(pastedNewTab.status).toBe(401);

    // Admin can update teacher's assigned sections & subjects cleanly
    const teacherId = tab2Login.body.user.id as number;
    const patchRes = await request(app)
      .patch(`/api/admin/teachers/${teacherId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        fullName: "OWASP Session Teacher",
        email: SEC_TEST_TEACHER_EMAIL,
        department: "BSCS",
        accountStatus: "active",
        assignments: [
          {
            course: "BSCS",
            yearLevel: "3rd",
            section: "BS6MA",
            subject: "CIS324",
          },
        ],
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.teacher.assignments).toHaveLength(1);
    expect(patchRes.body.teacher.assignments[0].section).toBe("BS6MA");
  });
});
