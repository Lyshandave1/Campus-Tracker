import { useEffect, useRef } from "react";
import { apiFetch, getTabSessionToken } from "../lib/api";

export type PortalEventTopic =
  | "attendance"
  | "students"
  | "teachers"
  | "settings"
  | "profile";

interface TopicSubscriber {
  topics: Set<PortalEventTopic>;
  callback: () => void;
  timer: number | null;
}

const CHANNEL_NAME = "campustrack-portal-events";
const LEADER_LOCK_NAME = "campustrack-sse-leader";

const subscribers = new Set<TopicSubscriber>();

let broadcastChannel: BroadcastChannel | null = null;
let leaderAbortController: AbortController | null = null;
let leaderActive = false;
let reconnectTimer: number | null = null;
let reconnectAttempt = 0;
let lifecycleBound = false;

function notifySubscribers(topic?: PortalEventTopic) {
  for (const sub of subscribers) {
    if (topic && !sub.topics.has(topic)) continue;
    if (sub.timer !== null) {
      window.clearTimeout(sub.timer);
    }
    sub.timer = window.setTimeout(() => {
      sub.timer = null;
      sub.callback();
    }, 150);
  }
}

function ensureBroadcastChannel() {
  if (
    broadcastChannel ||
    typeof window === "undefined" ||
    typeof BroadcastChannel === "undefined"
  ) {
    return;
  }
  broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
  broadcastChannel.onmessage = (event: MessageEvent<{ topic?: PortalEventTopic }>) => {
    const topic = event.data?.topic;
    if (topic) {
      notifySubscribers(topic);
    }
  };
}

function dispatchTopic(topic: PortalEventTopic) {
  notifySubscribers(topic);
  try {
    broadcastChannel?.postMessage({ topic });
  } catch {
    // Ignore closed channel errors
  }
}

function stopLeaderStream() {
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (leaderAbortController) {
    leaderAbortController.abort();
    leaderAbortController = null;
  }
  leaderActive = false;
}

function parseSseFrames(
  chunkText: string,
  bufferRef: { value: string },
  onEvent: (eventName: string, data: string) => void
) {
  bufferRef.value += chunkText;
  const parts = bufferRef.value.split("\n\n");
  bufferRef.value = parts.pop() ?? "";

  for (const frame of parts) {
    if (!frame.trim() || frame.startsWith(":")) continue;
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of frame.split(/\r?\n/)) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length > 0) {
      onEvent(eventName, dataLines.join("\n"));
    }
  }
}

async function runSseLoop(signal: AbortSignal): Promise<void> {
  while (!signal.aborted && subscribers.size > 0) {
    if (!getTabSessionToken()) {
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      await new Promise((resolve) => {
        reconnectTimer = window.setTimeout(resolve, 2000);
      });
      continue;
    }

    try {
      const response = await apiFetch("/api/events/stream", {
        method: "GET",
        headers: { Accept: "text/event-stream" },
        cache: "no-store",
        signal,
      });

      if (!response.ok || !response.body) {
        // Stop retrying if unauthorized/forbidden on this tab
        if (response.status === 401 || response.status === 403) {
          return;
        }
        throw new Error(`SSE status ${response.status}`);
      }

      const wasReconnecting = reconnectAttempt > 0;
      reconnectAttempt = 0;
      if (wasReconnecting) {
        notifySubscribers();
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const bufferRef = { value: "" };

      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;

        parseSseFrames(
          decoder.decode(value, { stream: true }),
          bufferRef,
          (eventName, rawData) => {
            if (eventName !== "update") return;
            try {
              const parsed = JSON.parse(rawData) as {
                topic?: PortalEventTopic;
              };
              if (parsed.topic) {
                dispatchTopic(parsed.topic);
              }
            } catch {
              // Ignore malformed SSE JSON frame
            }
          }
        );
      }
    } catch {
      if (signal.aborted) return;
    }

    if (signal.aborted || subscribers.size === 0) return;

    const delayMs = Math.min(15_000, 1_000 * Math.pow(2, reconnectAttempt));
    reconnectAttempt = Math.min(reconnectAttempt + 1, 5);
    await new Promise<void>((resolve) => {
      const onAbort = () => {
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        resolve();
      };
      signal.addEventListener("abort", onAbort, { once: true });
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, delayMs);
    });
  }
}

/**
 * Coordinates a single shared SSE stream across 5+ open tabs using Web Locks +
 * BroadcastChannel so browser HTTP/1.1 connection limits (6 sockets/origin) are
 * never exhausted while each tab keeps its own isolated sessionStorage token.
 */
function startRealtimeSync() {
  if (typeof window === "undefined") return;
  if (subscribers.size === 0 || !getTabSessionToken()) return;

  ensureBroadcastChannel();

  if (leaderActive) return;
  leaderActive = true;

  const controller = new AbortController();
  leaderAbortController = controller;

  const locksApi = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (locksApi?.request) {
    void locksApi
      .request(
        LEADER_LOCK_NAME,
        { mode: "exclusive", signal: controller.signal },
        async () => {
          await runSseLoop(controller.signal);
        }
      )
      .catch(() => {
        // Expected when AbortController cancels waiting for leadership
      })
      .finally(() => {
        if (leaderAbortController === controller) {
          leaderActive = false;
          leaderAbortController = null;
        }
      });
  } else {
    void runSseLoop(controller.signal).finally(() => {
      if (leaderAbortController === controller) {
        leaderActive = false;
        leaderAbortController = null;
      }
    });
  }
}

function ensureLifecycleListeners() {
  if (lifecycleBound || typeof window === "undefined") return;
  lifecycleBound = true;

  window.addEventListener("online", () => {
    reconnectAttempt = 0;
    startRealtimeSync();
    notifySubscribers();
  });

  window.addEventListener("offline", () => {
    stopLeaderStream();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && subscribers.size > 0) {
      startRealtimeSync();
      notifySubscribers();
    }
  });
}

export function useRealtimeEvents(
  topics: PortalEventTopic[],
  onEvent: () => void,
  enabled = true
) {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const topicsKey = topics.join(",");

  useEffect(() => {
    if (!enabled || !getTabSessionToken()) return;

    const parsedTopics = topicsKey
      .split(",")
      .filter(Boolean) as PortalEventTopic[];
    if (parsedTopics.length === 0) return;

    ensureLifecycleListeners();

    const subscriber: TopicSubscriber = {
      topics: new Set(parsedTopics),
      callback: () => onEventRef.current(),
      timer: null,
    };

    subscribers.add(subscriber);
    startRealtimeSync();

    return () => {
      if (subscriber.timer !== null) {
        window.clearTimeout(subscriber.timer);
      }
      subscribers.delete(subscriber);
      if (subscribers.size === 0) {
        stopLeaderStream();
      }
    };
  }, [topicsKey, enabled]);
}
