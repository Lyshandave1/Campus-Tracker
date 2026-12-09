import { apiFetch } from "./api";

const cache = new Map<string, unknown>();
const inflight = new Map<string, Promise<void>>();

export function getCached<T>(key: string): T | undefined {
  return cache.get(key) as T | undefined;
}

export function setCached<T>(key: string, value: T): void {
  cache.set(key, value);
}

export function prefetchJson<T>(
  url: string,
  extract: (data: unknown) => T | undefined
): void {
  if (cache.has(url) || inflight.has(url)) return;
  const req = apiFetch(url, { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data) return;
      const extracted = extract(data);
      if (extracted !== undefined) {
        cache.set(url, extracted);
      }
    })
    .catch(() => {})
    .finally(() => {
      inflight.delete(url);
    });
  inflight.set(url, req);
}

export function clearQueryCache(): void {
  cache.clear();
  inflight.clear();
}
