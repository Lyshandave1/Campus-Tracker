import { EventEmitter } from "node:events";

export type PortalEventTopic =
  | "attendance"
  | "students"
  | "teachers"
  | "settings"
  | "profile";

interface PortalEventPayload {
  topic: PortalEventTopic;
  at: string;
}

const emitter = new EventEmitter();
emitter.setMaxListeners(100);

export function emitPortalEvent(topic: PortalEventTopic): void {
  emitter.emit("portal-event", {
    topic,
    at: new Date().toISOString(),
  } satisfies PortalEventPayload);
}

export function subscribePortalEvents(
  listener: (event: PortalEventPayload) => void
): () => void {
  emitter.on("portal-event", listener);
  return () => {
    emitter.off("portal-event", listener);
  };
}
