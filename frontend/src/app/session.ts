import type { ApiClient } from "../api/client.ts";

export function createSession(api: ApiClient) {
  let restored: Promise<void> | null = null;

  return {
    async isAuthenticated(): Promise<boolean> {
      if (api.isAuthenticated()) return true;

      // A failed attempt is forgotten, so that the next one asks the server again.
      restored ??= api.restore().catch((error: unknown) => {
        restored = null;

        throw error;
      });

      await restored;

      return api.isAuthenticated();
    },
  };
}

export type Session = ReturnType<typeof createSession>;

export function safeRedirect(target: string | undefined, fallback = "/"): string {
  if (!target || !target.startsWith("/") || target.startsWith("//") || target.includes("\\")) {
    return fallback;
  }

  return target;
}
