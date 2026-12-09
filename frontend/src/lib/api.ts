const TAB_SESSION_STORAGE_KEY = "ct_tab_session_token";

export function getTabSessionToken(): string | null {
  try {
    return window.sessionStorage.getItem(TAB_SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setTabSessionToken(token: string): void {
  try {
    window.sessionStorage.setItem(TAB_SESSION_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearTabSessionToken(): void {
  try {
    window.sessionStorage.removeItem(TAB_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Per-tab authenticated fetch wrapper.
 * Sends this tab's isolated sessionStorage Bearer token and omits shared cookies
 * so multiple tabs (Admin + Teachers) never overwrite each other.
 */
export function apiFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("X-Tab-Session", "1");

  const token = getTabSessionToken();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  return fetch(input, {
    ...init,
    headers,
    credentials: "omit",
  });
}
