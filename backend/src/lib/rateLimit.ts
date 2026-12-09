import type { NextFunction, Request, Response } from "express";
import { getClientIp } from "./security.js";

interface RateBucket {
  count: number;
  resetAt: number;
}

interface LockoutEntry {
  failures: number;
  lockedUntil: number;
  lastAttemptAt: number;
}

const allBuckets = new Set<Map<string, RateBucket>>();
const loginLockouts = new Map<string, LockoutEntry>();

const LOCKOUT_MAX_FAILURES = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes

// Prune expired entries every 5 minutes without keeping Node alive
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const map of allBuckets) {
    for (const [key, entry] of map.entries()) {
      if (entry.resetAt <= now) {
        map.delete(key);
      }
    }
  }
  for (const [email, entry] of loginLockouts.entries()) {
    if (
      entry.lockedUntil <= now &&
      now - entry.lastAttemptAt > LOCKOUT_WINDOW_MS
    ) {
      loginLockouts.delete(email);
    }
  }
}, 5 * 60 * 1000);
cleanupTimer.unref();

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  message?: string;
}

/**
 * OWASP A04 / A07: In-memory fixed-window rate limiter with standard headers.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const store = new Map<string, RateBucket>();
  allBuckets.add(store);

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = `${options.keyPrefix}:${getClientIp(req)}`;
    let bucket = store.get(key);

    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      store.set(key, bucket);
    }

    bucket.count += 1;

    const remaining = Math.max(0, options.maxRequests - bucket.count);
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

    res.setHeader("X-RateLimit-Limit", String(options.maxRequests));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > options.maxRequests) {
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        error:
          options.message ||
          "Too many requests. Please wait a moment and try again.",
      });
      return;
    }

    next();
  };
}

export function checkLoginLockout(email: string): {
  locked: boolean;
  retryAfterSeconds: number;
} {
  const entry = loginLockouts.get(email.toLowerCase());
  if (!entry) return { locked: false, retryAfterSeconds: 0 };

  const now = Date.now();
  if (entry.lockedUntil > now) {
    return {
      locked: true,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((entry.lockedUntil - now) / 1000)
      ),
    };
  }
  return { locked: false, retryAfterSeconds: 0 };
}

export function recordFailedLogin(email: string): { lockedNow: boolean } {
  const key = email.toLowerCase();
  const now = Date.now();
  const existing = loginLockouts.get(key);

  if (!existing || now - existing.lastAttemptAt > LOCKOUT_WINDOW_MS) {
    loginLockouts.set(key, {
      failures: 1,
      lockedUntil: 0,
      lastAttemptAt: now,
    });
    return { lockedNow: false };
  }

  existing.failures += 1;
  existing.lastAttemptAt = now;

  if (existing.failures >= LOCKOUT_MAX_FAILURES) {
    existing.lockedUntil = now + LOCKOUT_DURATION_MS;
    return { lockedNow: true };
  }

  return { lockedNow: false };
}

export function clearFailedLogins(email: string): void {
  loginLockouts.delete(email.toLowerCase());
}

/** Clears all in-memory rate-limit & lockout buckets (useful for automated tests). */
export function resetRateLimiters(): void {
  for (const map of allBuckets) {
    map.clear();
  }
  loginLockouts.clear();
}
