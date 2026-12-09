import type { NextFunction, Request, Response } from "express";
import { z } from "zod";

const DEFAULT_DEV_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4000",
  "http://127.0.0.1:4000",
];

export function getAllowedOrigins(): string[] {
  const configured = process.env.ALLOWED_ORIGINS?.trim();
  if (configured) {
    return configured
      .split(",")
      .map((origin) => origin.trim().replace(/\/+$/, ""))
      .filter(Boolean);
  }
  return DEFAULT_DEV_ORIGINS;
}

export function getClientIp(req: Request): string {
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  return ip.slice(0, 64);
}

/**
 * OWASP A05: Security Misconfiguration
 * Sets strict defensive HTTP headers across all responses.
 */
export function securityHeadersMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Permissions-Policy",
    "camera=(self), microphone=(), geolocation=(), payment=()"
  );
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");

  if (req.path.startsWith("/api")) {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'none'"
    );
  }

  if (process.env.NODE_ENV === "production") {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }

  next();
}

/**
 * OWASP A01 / CSRF Defense-in-Depth
 * Rejects cross-origin state-changing requests (POST/PATCH/PUT/DELETE)
 * whose Origin or Referer does not match the server host or ALLOWED_ORIGINS.
 */
export function csrfOriginGuard(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    next();
    return;
  }

  const originHeader = req.headers.origin?.trim();
  const refererHeader = req.headers.referer?.trim();

  // Non-browser API clients (e.g. curl, supertest) don't send Origin/Referer
  if (!originHeader && !refererHeader) {
    next();
    return;
  }

  let requestOrigin = "";
  try {
    requestOrigin = originHeader
      ? new URL(originHeader).origin
      : new URL(refererHeader!).origin;
  } catch {
    res.status(403).json({ error: "Invalid request origin." });
    return;
  }

  const allowedOrigins = getAllowedOrigins();
  const hostHeader = req.headers.host;
  const protocol = req.secure ? "https" : "http";
  const sameHostOrigin = hostHeader ? `${protocol}://${hostHeader}` : "";

  if (
    requestOrigin === sameHostOrigin ||
    allowedOrigins.includes(requestOrigin)
  ) {
    next();
    return;
  }

  res.status(403).json({ error: "Cross-origin request blocked." });
}

/**
 * OWASP A03 / A10: Strict photoUrl validation
 * Only allows safe relative paths (e.g. /students/photo.jpg) or http(s) URLs.
 * Rejects javascript:, data:, file:, protocol-relative //, and control chars.
 */
export function isValidPhotoUrl(rawUrl: string): boolean {
  const value = rawUrl.trim();
  if (!value) return true;
  if (/[\x00-\x1f\x7f]/.test(value)) return false;

  if (value.startsWith("/")) {
    return !value.startsWith("//") && !value.includes("..");
  }

  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * OWASP A08: Data Integrity
 * Verifies decoded base64 avatar buffer starts with genuine PNG, JPEG, or WebP magic bytes.
 */
export function hasValidImageMagicBytes(dataUrl: string): boolean {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return false;

  const base64Part = dataUrl.slice(commaIdx + 1);
  let buf: Buffer;
  try {
    buf = Buffer.from(base64Part, "base64");
  } catch {
    return false;
  }

  if (buf.length < 12) return false;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a;

  // JPEG: FF D8 FF
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;

  // WebP: RIFF....WEBP
  const isWebp =
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP";

  return isPng || isJpeg || isWebp;
}

/**
 * OWASP A03: Escape PostgreSQL LIKE/ILIKE wildcard characters
 */
export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * OWASP A02 / A07: Strong password policy (minimum 8 chars, at least 1 letter & 1 number)
 */
export const strongPasswordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(128, "Password must be at most 128 characters.")
  .refine(
    (val) => /[A-Za-z]/.test(val) && /\d/.test(val),
    "Password must include at least one letter and one number."
  );
