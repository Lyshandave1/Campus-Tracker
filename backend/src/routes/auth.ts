import { randomBytes } from "node:crypto";
import { Router, type Response } from "express";
import { z } from "zod";
import { pool } from "../db/index.js";
import { logSecurityEvent } from "../lib/auditLog.js";
import {
  clearSessionCookie,
  createSessionToken,
  hashPassword,
  hashResetToken,
  requireAuth,
  setSessionCookie,
  verifyDummyPassword,
  verifyPassword,
  type AuthenticatedRequest,
  type UserRole,
} from "../lib/auth.js";
import { emitPortalEvent } from "../lib/events.js";
import {
  checkLoginLockout,
  clearFailedLogins,
  createRateLimiter,
  recordFailedLogin,
} from "../lib/rateLimit.js";
import {
  hasValidImageMagicBytes,
  strongPasswordSchema,
} from "../lib/security.js";

const AVATAR_DATA_URL_REGEX =
  /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;

const updateProfileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters.")
    .max(200, "Full name is too long."),
  email: z.string().trim().email("Enter a valid email address.").max(160),
  department: z
    .string()
    .trim()
    .max(120, "Department is too long.")
    .optional()
    .nullable(),
  avatarUrl: z
    .string()
    .max(500_000, "Avatar image is too large.")
    .refine(
      (val) => AVATAR_DATA_URL_REGEX.test(val) && hasValidImageMagicBytes(val),
      "Avatar must be a valid PNG, JPEG, or WebP image."
    )
    .optional()
    .nullable(),
});

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(160),
  password: z.string().min(1, "Password is required.").max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required.").max(128),
  newPassword: strongPasswordSchema,
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(160),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(10, "Invalid reset token.").max(256),
  newPassword: strongPasswordSchema,
});

const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  keyPrefix: "auth-login",
  message: "Too many sign-in attempts. Please wait 15 minutes and try again.",
});

const recoveryRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: "auth-recovery",
  message:
    "Too many password recovery attempts. Please wait 15 minutes and try again.",
});

const changePasswordRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: "auth-change-pw",
  message: "Too many password change attempts. Please try again later.",
});

export const authRouter = Router();

authRouter.post("/login", loginRateLimiter, async (req, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const normalizedEmail = parsed.data.email.toLowerCase();

  const lockout = checkLoginLockout(normalizedEmail);
  if (lockout.locked) {
    res.setHeader("Retry-After", String(lockout.retryAfterSeconds));
    logSecurityEvent({
      eventType: "LOGIN_LOCKED",
      req,
      actorEmail: normalizedEmail,
    });
    res.status(429).json({
      error:
        "Too many failed sign-in attempts for this account. Please try again in 15 minutes.",
    });
    return;
  }

  try {
    const result = await pool.query<{
      id: number;
      email: string;
      password_hash: string;
      full_name: string;
      role: UserRole;
      department: string | null;
      avatar_url: string | null;
      account_status: "active" | "disabled";
      token_version: number;
    }>(
      `
      SELECT id, email, password_hash, full_name, role, department, avatar_url, account_status, token_version
      FROM users
      WHERE LOWER(email) = $1
      LIMIT 1
      `,
      [normalizedEmail]
    );

    if (result.rowCount === 0) {
      verifyDummyPassword(parsed.data.password);
      recordFailedLogin(normalizedEmail);
      logSecurityEvent({
        eventType: "LOGIN_FAILED",
        req,
        actorEmail: normalizedEmail,
        details: { reason: "invalid_credentials" },
      });
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }

    const user = result.rows[0];
    if (!verifyPassword(parsed.data.password, user.password_hash)) {
      const { lockedNow } = recordFailedLogin(normalizedEmail);
      logSecurityEvent({
        eventType: lockedNow ? "LOGIN_LOCKED" : "LOGIN_FAILED",
        req,
        actorUserId: user.id,
        actorEmail: user.email,
        details: { reason: "invalid_password" },
      });
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }

    if (user.account_status !== "active") {
      logSecurityEvent({
        eventType: "LOGIN_FAILED",
        req,
        actorUserId: user.id,
        actorEmail: user.email,
        details: { reason: "account_disabled" },
      });
      res.status(403).json({
        error: "This account is currently disabled. Contact the administrator.",
      });
      return;
    }

    clearFailedLogins(normalizedEmail);
    const token = createSessionToken(user.id, user.role, user.token_version);
    const isTabSession = req.headers["x-tab-session"] === "1";
    if (isTabSession) {
      // Never set a browser-wide cookie for per-tab sessions so tabs stay isolated
      clearSessionCookie(res);
    } else {
      setSessionCookie(res, token);
    }

    logSecurityEvent({
      eventType: "LOGIN_SUCCESS",
      req,
      actorUserId: user.id,
      actorEmail: user.email,
      details: { role: user.role },
    });

    res.status(200).json({
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        department: user.department,
        avatarUrl: user.avatar_url ?? null,
        accountStatus: user.account_status,
      },
    });
  } catch (error) {
    console.error("[CampusTrack] Login error:", error);
    res.status(500).json({ error: "Unable to sign in right now." });
  }
});

authRouter.post("/logout", (req, res: Response) => {
  clearSessionCookie(res);
  logSecurityEvent({ eventType: "LOGOUT", req });
  res.status(200).json({ ok: true });
});

authRouter.get(
  "/me",
  requireAuth(),
  (req: AuthenticatedRequest, res: Response) => {
    const u = req.user!;
    res.status(200).json({
      user: {
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        department: u.department,
        avatarUrl: u.avatarUrl,
        accountStatus: u.accountStatus,
      },
    });
  }
);

authRouter.patch(
  "/profile",
  requireAuth(),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0].message });
      return;
    }

    const currentUser = req.user!;
    const normalizedEmail = parsed.data.email.toLowerCase();
    const nextDepartment =
      parsed.data.department !== undefined
        ? parsed.data.department?.trim() || null
        : currentUser.department;
    const nextAvatarUrl =
      parsed.data.avatarUrl !== undefined
        ? parsed.data.avatarUrl
        : currentUser.avatarUrl;

    try {
      const conflict = await pool.query<{ id: number }>(
        "SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2 LIMIT 1",
        [normalizedEmail, currentUser.id]
      );
      if ((conflict.rowCount ?? 0) > 0) {
        res
          .status(409)
          .json({ error: "That email address is already in use." });
        return;
      }

      const updatedRes = await pool.query<{
        id: number;
        email: string;
        full_name: string;
        role: UserRole;
        department: string | null;
        avatar_url: string | null;
        account_status: "active" | "disabled";
      }>(
        `
        UPDATE users
        SET
          full_name = $1,
          email = $2,
          department = $3,
          avatar_url = $4,
          updated_at = NOW()
        WHERE id = $5
        RETURNING id, email, full_name, role, department, avatar_url, account_status
        `,
        [
          parsed.data.fullName,
          normalizedEmail,
          nextDepartment,
          nextAvatarUrl,
          currentUser.id,
        ]
      );

      if (updatedRes.rowCount === 0) {
        res.status(404).json({ error: "Account not found." });
        return;
      }

      const row = updatedRes.rows[0];
      emitPortalEvent("profile");
      if (row.role === "teacher") {
        emitPortalEvent("teachers");
      }

      res.status(200).json({
        user: {
          id: row.id,
          email: row.email,
          fullName: row.full_name,
          role: row.role,
          department: row.department,
          avatarUrl: row.avatar_url ?? null,
          accountStatus: row.account_status,
        },
      });
    } catch (error) {
      console.error("[CampusTrack] Profile update error:", error);
      res.status(500).json({ error: "Unable to update profile right now." });
    }
  }
);

authRouter.post(
  "/change-password",
  changePasswordRateLimiter,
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
        !verifyPassword(
          parsed.data.currentPassword,
          userRes.rows[0].password_hash
        )
      ) {
        res.status(400).json({ error: "Current password is incorrect." });
        return;
      }

      // Bump token_version to revoke all other active sessions for this user
      const updated = await pool.query<{ token_version: number }>(
        `
        UPDATE users
        SET password_hash = $1,
            token_version = token_version + 1,
            updated_at = NOW()
        WHERE id = $2
        RETURNING token_version
        `,
        [hashPassword(parsed.data.newPassword), req.user!.id]
      );

      const nextVersion = updated.rows[0]?.token_version ?? req.user!.tokenVersion + 1;
      const freshToken = createSessionToken(
        req.user!.id,
        req.user!.role,
        nextVersion
      );
      if (req.headers["x-tab-session"] !== "1") {
        setSessionCookie(res, freshToken);
      }

      logSecurityEvent({
        eventType: "PASSWORD_CHANGED",
        req,
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
      });

      res.status(200).json({
        message: "Password updated successfully.",
        token: freshToken,
      });
    } catch (error) {
      console.error("[CampusTrack] Change password error:", error);
      res.status(500).json({ error: "Failed to update password." });
    }
  }
);

authRouter.post(
  "/forgot-password",
  recoveryRateLimiter,
  async (req, res: Response) => {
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

      logSecurityEvent({
        eventType: "PASSWORD_RESET_REQUESTED",
        req,
        actorUserId: userRes.rows[0]?.id ?? null,
        actorEmail: normalizedEmail,
      });

      if (
        (userRes.rowCount ?? 0) === 0 ||
        userRes.rows[0].account_status !== "active"
      ) {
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

      res.status(200).json({
        message:
          "If an active account exists for that email, a password reset link has been generated.",
        ...(process.env.NODE_ENV !== "production"
          ? { devResetToken: rawToken }
          : {}),
      });
    } catch (error) {
      console.error("[CampusTrack] Forgot password error:", error);
      res
        .status(500)
        .json({ error: "Failed to process password reset request." });
    }
  }
);

authRouter.post(
  "/reset-password",
  recoveryRateLimiter,
  async (req, res: Response) => {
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
        FOR UPDATE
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

      const { user_id: userId } = tokenRes.rows[0];

      // Update password and revoke all existing sessions for this user
      await client.query(
        `
        UPDATE users
        SET password_hash = $1,
            token_version = token_version + 1,
            updated_at = NOW()
        WHERE id = $2
        `,
        [hashPassword(parsed.data.newPassword), userId]
      );

      // Invalidate all unused reset tokens for this user
      await client.query(
        "UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL",
        [userId]
      );

      await client.query("COMMIT");

      logSecurityEvent({
        eventType: "PASSWORD_RESET_COMPLETED",
        req,
        actorUserId: userId,
      });

      res.status(200).json({
        message:
          "Password reset complete. You can now sign in with your new password.",
      });
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("[CampusTrack] Reset password error:", error);
      res.status(500).json({ error: "Failed to reset password." });
    } finally {
      client.release();
    }
  }
);
