import { randomBytes } from "node:crypto";
import { Router, type Response } from "express";
import { z } from "zod";
import { pool } from "../db/index.js";
import {
  clearSessionCookie,
  createSessionToken,
  hashPassword,
  hashResetToken,
  requireAuth,
  setSessionCookie,
  verifyPassword,
  type AuthenticatedRequest,
  type UserRole,
} from "../lib/auth.js";
import { formatAssignmentRow } from "../lib/mappers.js";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required."),
  newPassword: z
    .string()
    .min(6, "New password must be at least 6 characters.")
    .max(128),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(10, "Invalid reset token."),
  newPassword: z
    .string()
    .min(6, "New password must be at least 6 characters.")
    .max(128),
});

export const authRouter = Router();

authRouter.post("/login", async (req, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const normalizedEmail = parsed.data.email.toLowerCase();

  try {
    const result = await pool.query<{
      id: number;
      email: string;
      password_hash: string;
      full_name: string;
      role: UserRole;
      department: string | null;
      account_status: "active" | "disabled";
    }>(
      `
      SELECT id, email, password_hash, full_name, role, department, account_status
      FROM users
      WHERE LOWER(email) = $1
      LIMIT 1
      `,
      [normalizedEmail]
    );

    if (result.rowCount === 0) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }

    const user = result.rows[0];
    if (!verifyPassword(parsed.data.password, user.password_hash)) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }

    if (user.account_status !== "active") {
      res.status(403).json({
        error: "This account is currently disabled. Contact the administrator.",
      });
      return;
    }

    const token = createSessionToken(user.id, user.role);
    setSessionCookie(res, token);

    res.status(200).json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        department: user.department,
        accountStatus: user.account_status,
      },
    });
  } catch (error) {
    console.error("[CampusTrack] Login error:", error);
    res.status(500).json({ error: "Unable to sign in right now." });
  }
});

authRouter.post("/logout", (_req, res: Response) => {
  clearSessionCookie(res);
  res.status(200).json({ ok: true });
});

authRouter.get(
  "/me",
  requireAuth(),
  async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    try {
      let assignments: Array<{
        id: number;
        course: string;
        yearLevel: string;
        section: string;
        subject: string;
      }> = [];

      if (user.role === "teacher") {
        const assignRes = await pool.query<{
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
          [user.id]
        );
        assignments = assignRes.rows.map(formatAssignmentRow);
      }

      res.status(200).json({ user, assignments });
    } catch (error) {
      console.error("[CampusTrack] Failed to fetch current user:", error);
      res.status(500).json({ error: "Failed to load profile." });
    }
  }
);

authRouter.post(
  "/change-password",
  requireAuth(),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0].message });
      return;
    }

    try {
      const userRes = await pool.query<{ password_hash: string }>(
        "SELECT password_hash FROM users WHERE id = $1 LIMIT 1",
        [req.user!.id]
      );
      if (
        userRes.rowCount === 0 ||
        !verifyPassword(parsed.data.currentPassword, userRes.rows[0].password_hash)
      ) {
        res.status(400).json({ error: "Current password is incorrect." });
        return;
      }

      await pool.query(
        "UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2",
        [hashPassword(parsed.data.newPassword), req.user!.id]
      );

      res.status(200).json({ message: "Password updated successfully." });
    } catch (error) {
      console.error("[CampusTrack] Change password error:", error);
      res.status(500).json({ error: "Failed to update password." });
    }
  }
);

authRouter.post("/forgot-password", async (req, res: Response) => {
  const parsed = forgotPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const normalizedEmail = parsed.data.email.toLowerCase();

  try {
    const userRes = await pool.query<{ id: number; account_status: string }>(
      "SELECT id, account_status FROM users WHERE LOWER(email) = $1 LIMIT 1",
      [normalizedEmail]
    );

    if ((userRes.rowCount ?? 0) === 0 || userRes.rows[0].account_status !== "active") {
      res.status(200).json({
        message:
          "If an active account exists for that email, a password reset link has been generated.",
      });
      return;
    }

    const rawToken = randomBytes(24).toString("hex");
    const tokenHash = hashResetToken(rawToken);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await pool.query(
      `
      INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
      VALUES ($1, $2, $3)
      `,
      [userRes.rows[0].id, tokenHash, expiresAt.toISOString()]
    );

    const devResetPath = `/reset-password?token=${rawToken}`;
    res.status(200).json({
      message:
        "If an active account exists for that email, a password reset link has been generated.",
      ...(process.env.NODE_ENV !== "production"
        ? { devResetToken: rawToken, devResetPath }
        : {}),
    });
  } catch (error) {
    console.error("[CampusTrack] Forgot password error:", error);
    res.status(500).json({ error: "Failed to process password reset request." });
  }
});

authRouter.post("/reset-password", async (req, res: Response) => {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const tokenHash = hashResetToken(parsed.data.token);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const tokenRes = await client.query<{
      id: number;
      user_id: number;
    }>(
      `
      SELECT id, user_id
      FROM password_reset_tokens
      WHERE token_hash = $1
        AND used_at IS NULL
        AND expires_at > NOW()
      LIMIT 1
      `,
      [tokenHash]
    );

    if ((tokenRes.rowCount ?? 0) === 0) {
      await client.query("ROLLBACK");
      res.status(400).json({
        error: "Reset link is invalid or has expired. Request a new one.",
      });
      return;
    }

    const { id: tokenId, user_id: userId } = tokenRes.rows[0];

    await client.query(
      "UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2",
      [hashPassword(parsed.data.newPassword), userId]
    );

    await client.query(
      "UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1",
      [tokenId]
    );

    await client.query("COMMIT");
    res.status(200).json({
      message: "Password reset complete. You can now sign in with your new password.",
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("[CampusTrack] Reset password error:", error);
    res.status(500).json({ error: "Failed to reset password." });
  } finally {
    client.release();
  }
});
