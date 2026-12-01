import type { ApiClient } from "../api/client.ts";

/**
 * Tracks whether the page has tried to restore a session from the refresh
 * cookie. The first check on page load calls POST /auth/refresh once; later
 * checks only look at the in-memory access token.
 */
export function createSession(api: ApiClient) {
  let restored: Promise<void> | null = null;

  return {
    async isAuthenticated(): Promise<boolean> {
      restored ??= api.refresh().then(() => undefined);

      await restored;

      return api.isAuthenticated();
    },
  };
}

export type Session = ReturnType<typeof createSession>;

/**
 * Only same-app paths are allowed as a post-login target, so a crafted
 * `?redirect=` cannot send the user to another site.
 */
export function safeRedirect(target: string | undefined, fallback = "/transactions"): string {
  if (!target || !target.startsWith("/") || target.startsWith("//") || target.includes("\\")) {
    return fallback;
  }

  return target;
}
