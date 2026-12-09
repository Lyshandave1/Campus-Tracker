import type { Request } from "express";
import { pool } from "../db/index.js";
import { getClientIp } from "./security.js";

export type SecurityEventType =
  | "LOGIN_SUCCESS"
  | "LOGIN_FAILED"
  | "LOGIN_LOCKED"
  | "LOGOUT"
  | "PASSWORD_CHANGED"
  | "PASSWORD_RESET_REQUESTED"
  | "PASSWORD_RESET_COMPLETED"
  | "ADMIN_TEACHER_CREATED"
  | "ADMIN_TEACHER_UPDATED"
  | "ADMIN_TEACHER_DELETED"
  | "ADMIN_STUDENT_DELETED"
  | "ADMIN_SETTINGS_UPDATED"
  | "ACCESS_DENIED";

interface AuditLogPayload {
  eventType: SecurityEventType;
  req?: Request;
  actorUserId?: number | null;
  actorEmail?: string | null;
  details?: Record<string, unknown>;
}

/**
 * OWASP A09: Security Logging and Monitoring
 * Records security-relevant actions in PostgreSQL without ever blocking or
 * crashing the request path. Never pass raw passwords or tokens in `details`.
 */
export function logSecurityEvent(payload: AuditLogPayload): void {
  const ipAddress = payload.req ? getClientIp(payload.req) : null;
  const userAgent =
    typeof payload.req?.headers["user-agent"] === "string"
      ? payload.req.headers["user-agent"].slice(0, 255)
      : null;

  void pool
    .query(
      `
      INSERT INTO security_audit_logs (
        event_type,
        actor_user_id,
        actor_email,
        ip_address,
        user_agent,
        details
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      `,
      [
        payload.eventType,
        payload.actorUserId ?? null,
        payload.actorEmail ?? null,
        ipAddress,
        userAgent,
        payload.details ? JSON.stringify(payload.details) : null,
      ]
    )
    .catch((error) => {
      console.error("[CampusTrack] Security audit log write failed:", error);
    });
}
