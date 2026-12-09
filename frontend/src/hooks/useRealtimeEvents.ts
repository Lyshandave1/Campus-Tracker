import { useEffect, useRef } from "react";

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

const subscribers = new Set<TopicSubscriber>();

let sharedSource: EventSource | null = null;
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

function closeSharedSource() {
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (sharedSource) {
    sharedSource.close();
    sharedSource = null;
  }
}

function scheduleReconnect() {
  if (subscribers.size === 0 || reconnectTimer !== null) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;

  const delayMs = Math.min(15_000, 1_000 * Math.pow(2, reconnectAttempt));
  reconnectAttempt = Math.min(reconnectAttempt + 1, 5);

  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    connectSharedSource();
  }, delayMs);
}

function connectSharedSource() {
  if (typeof window === "undefined" || typeof EventSource === "undefined") {
    return;
  }
  if (subscribers.size === 0) return;
  if (sharedSource && sharedSource.readyState !== EventSource.CLOSED) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;

  const source = new EventSource("/api/events/stream");
  sharedSource = source;

  source.addEventListener("connected", () => {
    const wasReconnecting = reconnectAttempt > 0;
    reconnectAttempt = 0;
    if (wasReconnecting) {
      notifySubscribers();
    }
  });

  source.onopen = () => {
    reconnectAttempt = 0;
  };

  source.addEventListener("update", ((event: MessageEvent<string>) => {
    try {
      const parsed = JSON.parse(event.data) as { topic?: PortalEventTopic };
      if (parsed.topic) {
        notifySubscribers(parsed.topic);
      }
    } catch {
      // Ignore malformed SSE frame
    }
  }) as EventListener);

  source.onerror = () => {
    if (sharedSource === source) {
      source.close();
      sharedSource = null;
    }
    scheduleReconnect();
  };
}

function ensureLifecycleListeners() {
  if (lifecycleBound || typeof window === "undefined") return;
  lifecycleBound = true;

  window.addEventListener("online", () => {
    reconnectAttempt = 0;
    connectSharedSource();
    notifySubscribers();
  });

  window.addEventListener("offline", () => {
    closeSharedSource();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && subscribers.size > 0) {
      if (!sharedSource || sharedSource.readyState === EventSource.CLOSED) {
        reconnectAttempt = 0;
        connectSharedSource();
      }
      notifySubscribers();
    }
  });
}

export function useRealtimeEvents(
  topics: PortalEventTopic[],
  onEvent: () => void
) {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const topicsKey = topics.join(",");

  useEffect(() => {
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
    connectSharedSource();

    return () => {
      if (subscriber.timer !== null) {
        window.clearTimeout(subscriber.timer);
      }
      subscribers.delete(subscriber);
      if (subscribers.size === 0) {
        closeSharedSource();
      }
    };
  }, [topicsKey]);
}
