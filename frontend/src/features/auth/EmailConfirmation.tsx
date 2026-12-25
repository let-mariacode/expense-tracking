import { useState, type FormEvent } from "react";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type { User } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { Button } from "@/components/ui/button.tsx";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { mailLanguage } from "@/lib/mail-language.ts";

import { AuthField } from "./AuthCard.tsx";
import { meQueryKey } from "./queries.ts";
import { codeSchema } from "./validation.ts";

/** Confirms the current address, or the one the account is changing to, with a mailed code. */
export function EmailConfirmation({ user }: { user: User }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();

  const [code, setCode] = useState("");
  const [invalid, setInvalid] = useState<TranslationKey>();

  const pending = user.pending_email;

  const language = () => mailLanguage(i18n.language);

  const save = (updated: User) => {
    setCode("");
    queryClient.setQueryData(meQueryKey, updated);
  };

  const send = useMutation({ mutationFn: () => api.resendVerification(language()) });

  const confirm = useMutation({
    mutationFn: (value: string) => api.confirmEmail({ code: value, language: language() }),
    onSuccess: save,
  });

  const cancel = useMutation({ mutationFn: () => api.cancelEmailChange(), onSuccess: save });

  // A change of address has sent its code already; the current address sends one when asked.
  const entering = pending !== null || send.isSuccess || send.isError;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const parsed = codeSchema.safeParse(code);

    if (!parsed.success) {
      setInvalid(parsed.error.issues[0]?.message as TranslationKey);

      return;
    }

    setInvalid(undefined);
    confirm.mutate(parsed.data);
  }

  const failed = [confirm, send, cancel].find((mutation) => mutation.isError);

  return (
    <div className="grid gap-2.5">
      <span>
        {pending
          ? t("auth.verify.pending", { email: pending, current: user.email })
          : t("auth.verify.banner", { email: user.email })}
      </span>

      {failed ? <span role="alert">{t(errorMessageKey(failed.error))}</span> : null}

      {send.isSuccess ? <output>{t("auth.code.sent")}</output> : null}

      {entering ? (
        <form className="flex flex-wrap items-end gap-2.5" onSubmit={onSubmit} noValidate>
          <AuthField
            id="email-code"
            label={t("auth.code.label")}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            error={invalid ? t(invalid) : undefined}
          />

          <Button type="submit" disabled={confirm.isPending}>
            {t("auth.verify.submit")}
          </Button>
        </form>
      ) : null}

      <div className="flex flex-wrap gap-2.5">
        <Button variant="secondary" disabled={send.isPending} onClick={() => send.mutate()}>
          {t(entering ? "auth.code.resend" : "auth.verify.send")}
        </Button>

        {pending ? (
          <Button variant="secondary" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            {t("auth.verify.cancel")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
