import { useState, type FormEvent } from "react";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { ApiError } from "@/api/client.ts";
import { useApi } from "@/app/api-context.ts";
import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { mailLanguage } from "@/lib/mail-language.ts";

import { AuthField, AuthHeader, AuthLayout, AuthSwitch } from "./AuthCard.tsx";
import { passwordResetQueryOptions } from "./queries.ts";
import { ResetCodeStep } from "./ResetCodeStep.tsx";
import { emailSchema } from "./validation.ts";

export function ForgotPasswordPage() {
  const api = useApi();
  const { t, i18n } = useTranslation();

  const [email, setEmail] = useState("");
  const [error, setError] = useState<TranslationKey>();

  const state = useQuery(passwordResetQueryOptions(api));

  const [sentTo, setSentTo] = useState<string>();
  const [resent, setResent] = useState(false);

  const send = useMutation({
    mutationFn: (address: string) =>
      api.requestPasswordReset({ email: address, language: mailLanguage(i18n.language) }),

    onSuccess: (_result, address) => {
      setResent(sentTo !== undefined);
      setSentTo(address);
    },

    onError: (failure, address) => {
      if (failure instanceof ApiError && failure.code === "rate_limited") setSentTo(address);
    },
  });

  const unavailable = state.data?.available === false;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const parsed = emailSchema.safeParse(email);

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message as TranslationKey);
      send.reset();

      return;
    }

    setError(undefined);
    send.mutate(parsed.data);
  }

  if (unavailable) {
    return (
      <AuthLayout>
        <AuthHeader title={t("auth.reset.title")} description={t("auth.reset.unavailable")} />

        <AuthSwitch text={t("auth.reset.remember")} to="/login" label={t("auth.reset.back")} />
      </AuthLayout>
    );
  }

  if (sentTo) {
    return (
      <ResetCodeStep
        email={sentTo}
        sendError={send.error}
        resent={resent && send.isSuccess}
        sending={send.isPending}
        onResend={() => send.mutate(sentTo)}
        onBack={() => {
          send.reset();
          setResent(false);
          setSentTo(undefined);
        }}
      />
    );
  }

  return (
    <AuthLayout>
      <AuthHeader title={t("auth.reset.title")} description={t("auth.reset.description")} />

      <form className="flex flex-col gap-4.5" onSubmit={onSubmit} noValidate>
        {send.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{t(errorMessageKey(send.error))}</AlertDescription>
          </Alert>
        ) : null}

        <AuthField
          id="reset-email"
          label={t("auth.email")}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={error ? t(error) : undefined}
        />

        <Button type="submit" size="lg" className="h-13 font-extrabold" disabled={send.isPending}>
          {t("auth.reset.submit")}
        </Button>

        <AuthSwitch text={t("auth.reset.remember")} to="/login" label={t("auth.reset.back")} />
      </form>
    </AuthLayout>
  );
}
