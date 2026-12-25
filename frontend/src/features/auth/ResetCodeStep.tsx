import { useState, type FormEvent } from "react";

import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { useApi } from "@/app/api-context.ts";
import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";

import { AuthField, AuthHeader, AuthLayout } from "./AuthCard.tsx";
import { codeSchema, newPasswordSchema } from "./validation.ts";

/** The second step of a password reset: the mailed code and the new password together. */
export function ResetCodeStep(props: {
  email: string;
  sendError: unknown;
  sending: boolean;
  resent: boolean;
  onResend(): void;
  onBack(): void;
}) {
  const api = useApi();
  const { t } = useTranslation();

  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, TranslationKey>>({});

  const save = useMutation({
    mutationFn: (input: { code: string; new_password: string }) =>
      api.confirmPasswordReset({ email: props.email, ...input }),
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const found: Record<string, TranslationKey> = {};

    const typed = codeSchema.safeParse(code);
    const checked = newPasswordSchema.safeParse(password);

    if (!typed.success) found["code"] = typed.error.issues[0]?.message as TranslationKey;

    if (!checked.success) found["password"] = checked.error.issues[0]?.message as TranslationKey;

    if (password !== confirm) found["confirm"] = "validation.passwordMismatch";

    setErrors(found);

    if (typed.success && Object.keys(found).length === 0) {
      save.mutate({ code: typed.data, new_password: password });
    }
  }

  const message = (key: TranslationKey | undefined) => (key ? t(key) : undefined);

  if (save.isSuccess) {
    return (
      <AuthLayout>
        <AuthHeader
          title={t("auth.newPassword.done")}
          description={t("auth.newPassword.doneText")}
        />

        <Button asChild size="lg" className="h-13 font-extrabold">
          <Link to="/login">{t("auth.reset.back")}</Link>
        </Button>
      </AuthLayout>
    );
  }

  const failure = save.error ?? props.sendError;

  return (
    <AuthLayout>
      <AuthHeader
        title={t("auth.newPassword.title")}
        description={t("auth.newPassword.description", { email: props.email })}
      />

      <form className="flex flex-col gap-4.5" onSubmit={onSubmit} noValidate>
        {failure ? (
          <Alert variant="destructive">
            <AlertDescription>{t(errorMessageKey(failure))}</AlertDescription>
          </Alert>
        ) : null}

        <AuthField
          id="reset-code"
          label={t("auth.code.label")}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          hint={t("auth.code.hint")}
          error={message(errors["code"])}
        />

        <AuthField
          id="new-password"
          label={t("settings.security.newPassword")}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          hint={t("auth.register.passwordHint")}
          error={message(errors["password"])}
        />

        <AuthField
          id="new-password-confirm"
          label={t("auth.register.confirmPassword")}
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          error={message(errors["confirm"])}
        />

        {props.resent ? <output className="text-13">{t("auth.code.sent")}</output> : null}

        <Button type="submit" size="lg" className="h-13 font-extrabold" disabled={save.isPending}>
          {save.isPending ? t("common.saving") : t("auth.newPassword.submit")}
        </Button>

        <Button type="button" variant="secondary" disabled={props.sending} onClick={props.onResend}>
          {t("auth.code.resend")}
        </Button>

        <Button type="button" variant="secondary" onClick={props.onBack}>
          {t("auth.code.otherEmail")}
        </Button>
      </form>
    </AuthLayout>
  );
}
