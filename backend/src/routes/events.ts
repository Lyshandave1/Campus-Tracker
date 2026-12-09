import { Router, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../lib/auth.js";
import { subscribePortalEvents } from "../lib/events.js";
import { getClientIp } from "../lib/security.js";

const MAX_SSE_CONNECTIONS_PER_IP = 20;
const activeConnectionsByIp = new Map<string, number>();

export const eventsRouter = Router();

// OWASP A01 / A04: Require authentication & bound concurrent SSE connections per IP
eventsRouter.get(
  "/stream",
  requireAuth(),
  (req: AuthenticatedRequest, res: Response) => {
    const clientIp = getClientIp(req);
    const currentCount = activeConnectionsByIp.get(clientIp) ?? 0;

    if (currentCount >= MAX_SSE_CONNECTIONS_PER_IP) {
      res.status(429).json({
        error: "Too many active real-time connections from this network.",
      });
      return;
    }

    activeConnectionsByIp.set(clientIp, currentCount + 1);

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    req.socket.setTimeout(0);
    req.socket.setKeepAlive(true, 15_000);
    res.flushHeaders?.();

    const safeWrite = (chunk: string) => {
      if (res.writableEnded || res.destroyed) return;
      try {
        res.write(chunk);
      } catch {
        cleanup();
      }
    };

    let closed = false;
    const unsubscribe = subscribePortalEvents((payload) => {
      safeWrite(`event: update\ndata: ${JSON.stringify(payload)}\n\n`);
    });

    const heartbeat = setInterval(() => {
      safeWrite(": ping\n\n");
    }, 20_000);

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      const remaining = (activeConnectionsByIp.get(clientIp) ?? 1) - 1;
      if (remaining <= 0) {
        activeConnectionsByIp.delete(clientIp);
      } else {
        activeConnectionsByIp.set(clientIp, remaining);
      }
    };

    req.on("close", cleanup);
    res.on("error", cleanup);

    safeWrite(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  }
);
