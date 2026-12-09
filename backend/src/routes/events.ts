import { Router, type Request, type Response } from "express";
import { subscribePortalEvents } from "../lib/events.js";

export const eventsRouter = Router();

eventsRouter.get("/stream", (req: Request, res: Response) => {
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
  };

  req.on("close", cleanup);
  res.on("error", cleanup);

  safeWrite(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
});
