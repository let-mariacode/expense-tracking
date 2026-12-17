import type { ApiClient } from "../api/client.ts";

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

export function safeRedirect(target: string | undefined, fallback = "/transactions"): string {
  if (!target || !target.startsWith("/") || target.startsWith("//") || target.includes("\\")) {
    return fallback;
  }

  return target;
}
