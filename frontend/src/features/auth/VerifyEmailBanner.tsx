import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";

import type { User } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";

import { EmailConfirmation } from "./EmailConfirmation.tsx";
import { passwordResetQueryOptions } from "./queries.ts";

/** A reminder, not a wall: an unconfirmed address does not stop anyone using the application. */
export function VerifyEmailBanner({ user }: { user: User }) {
  const api = useApi();

  const path = useRouterState({ select: (state) => state.location.pathname });

  const waiting = user.pending_email !== null || !user.email_verified;

  const mail = useQuery({ ...passwordResetQueryOptions(api), enabled: waiting });

  // Without mail there is nothing to confirm it with. Settings show a change that waits themselves.
  if (!waiting || !mail.data?.available) return null;

  if (path === "/profile" && user.pending_email) return null;

  return (
    <aside className="mb-4 rounded-14 border border-accent-from/35 bg-accent-from/10 px-3.5 py-3 text-13 text-chip-foreground">
      <EmailConfirmation key={user.pending_email ?? user.email} user={user} />
    </aside>
  );
}
