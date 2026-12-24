import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type { User } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { Button } from "@/components/ui/button.tsx";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { mailLanguage } from "@/lib/mail-language.ts";

import { passwordResetQueryOptions } from "./queries.ts";

/** A reminder, not a wall: an unconfirmed address does not stop anyone using the application. */
export function VerifyEmailBanner({ user }: { user: User }) {
  const api = useApi();
  const { t, i18n } = useTranslation();

  const mail = useQuery({ ...passwordResetQueryOptions(api), enabled: !user.email_verified });

  const send = useMutation({
    mutationFn: () => api.resendVerification(mailLanguage(i18n.language)),
  });

  // Without mail there is nothing to confirm it with.
  if (user.email_verified || !mail.data?.available) return null;

  return (
    <aside className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-14 border border-accent-from/35 bg-accent-from/10 px-3.5 py-3 text-13 text-chip-foreground">
      <span>{t("auth.verify.banner", { email: user.email })}</span>

      {send.isSuccess ? (
        <output>{t("auth.verify.sent")}</output>
      ) : (
        <span className="flex items-center gap-3">
          {send.isError ? <span role="alert">{t(errorMessageKey(send.error))}</span> : null}

          <Button variant="secondary" disabled={send.isPending} onClick={() => send.mutate()}>
            {t("auth.verify.resend")}
          </Button>
        </span>
      )}
    </aside>
  );
}
