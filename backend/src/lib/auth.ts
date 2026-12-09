import {
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { pool } from "../db/index.js";

export type UserRole = "admin" | "teacher";

interface AuthenticatedUser {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  department: string | null;
  avatarUrl: string | null;
  accountStatus: "active" | "disabled";
  tokenVersion: number;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

const SESSION_COOKIE_NAME = "ct_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };

// Pre-computed dummy hash used to equalize timing when a login email doesn't exist
const DUMMY_PASSWORD_HASH = `${randomBytes(16).toString("hex")}:${scryptSync(
  "campustrack-dummy-timing-guard",
  "00112233445566778899aabbccddeeff",
  64,
  SCRYPT_OPTIONS
).toString("hex")}`;

let warnedWeakSecret = false;

function getSessionSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) {
    if (process.env.NODE_ENV === "production" && explicit.length < 32) {
      throw new Error(
        "SESSION_SECRET must be at least 32 characters in production."
      );
    }
    return explicit;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "SESSION_SECRET must be configured in production (minimum 32 characters)."
    );
  }

  if (!warnedWeakSecret) {
    warnedWeakSecret = true;
    console.warn(
      "[CampusTrack] Warning: SESSION_SECRET is not set. Set a random 32+ char SESSION_SECRET in .env before deploying to production."
    );
  }

  const dbUrl = process.env.DATABASE_URL?.trim();
  if (!dbUrl) {
    throw new Error("SESSION_SECRET or DATABASE_URL must be configured.");
  }
  return createHash("sha256").update(`ct-session:${dbUrl}`).digest("hex");
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64, SCRYPT_OPTIONS).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const actualBuf = scryptSync(password, salt, 64, SCRYPT_OPTIONS);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

/** Runs an equivalent scrypt check to prevent timing-based account enumeration. */
export function verifyDummyPassword(password: string): void {
  verifyPassword(password, DUMMY_PASSWORD_HASH);
}

export function hashResetToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

interface SessionPayload {
  userId: number;
  role: UserRole;
  v: number;
  exp: number;
}

export function createSessionToken(
  userId: number,
  role: UserRole,
  tokenVersion = 1
): string {
  const payload: SessionPayload = {
    userId,
    role,
    v: tokenVersion,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sig = createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (!encoded || !providedSig) return null;

  const expectedSig = createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as Partial<SessionPayload>;
    if (
      typeof parsed.userId !== "number" ||
      (parsed.role !== "admin" && parsed.role !== "teacher") ||
      typeof parsed.exp !== "number" ||
      parsed.exp < Date.now() ||
      typeof parsed.v !== "number"
    ) {
      return null;
    }
    return parsed as SessionPayload;
  } catch {
    return null;
  }
}

function parseCookies(
  cookieHeader: string | undefined
): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      // Ignore malformed URI-encoded cookie values instead of throwing 500
    }
  }
  return result;
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_MS,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
}

export function requireAuth(allowedRoles?: UserRole[]) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const authHeader = req.headers.authorization?.trim();
      const bearerToken =
        authHeader && authHeader.toLowerCase().startsWith("bearer ")
          ? authHeader.slice(7).trim()
          : "";

      const cookies = parseCookies(req.headers.cookie);
      const cookieToken = cookies[SESSION_COOKIE_NAME] || "";

      const usingBearer = Boolean(bearerToken);
      const token = usingBearer ? bearerToken : cookieToken;

      if (!token) {
        res.status(401).json({ error: "Authentication required." });
        return;
      }

      const payload = verifySessionToken(token);
      if (!payload) {
        if (!usingBearer) clearSessionCookie(res);
        res
          .status(401)
          .json({ error: "Session expired. Please sign in again." });
        return;
      }

      const result = await pool.query<{
        id: number;
        email: string;
        full_name: string;
        role: UserRole;
        department: string | null;
        avatar_url: string | null;
        account_status: "active" | "disabled";
        token_version: number;
      }>(
        `
        SELECT id, email, full_name, role, department, avatar_url, account_status, token_version
        FROM users
        WHERE id = $1
        LIMIT 1
        `,
        [payload.userId]
      );

      if (result.rowCount === 0) {
        if (!usingBearer) clearSessionCookie(res);
        res.status(401).json({ error: "Account not found." });
        return;
      }

      const row = result.rows[0];
      if (row.account_status !== "active") {
        if (!usingBearer) clearSessionCookie(res);
        res.status(403).json({ error: "This account has been disabled." });
        return;
      }

      if (row.token_version !== payload.v) {
        if (!usingBearer) clearSessionCookie(res);
        res
          .status(401)
          .json({ error: "Session has been revoked. Please sign in again." });
        return;
      }

      if (allowedRoles && !allowedRoles.includes(row.role)) {
        res.status(403).json({ error: "Access denied for your role." });
        return;
      }

      req.user = {
        id: row.id,
        email: row.email,
        fullName: row.full_name,
        role: row.role,
        department: row.department,
        avatarUrl: row.avatar_url ?? null,
        accountStatus: row.account_status,
        tokenVersion: row.token_version,
      };
      next();
    } catch (error) {
      console.error("[CampusTrack] Auth middleware error:", error);
      res.status(500).json({ error: "Authentication check failed." });
    }
  };
}
