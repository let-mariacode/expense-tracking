import { useEffect, useState, type FormEvent } from "react";

import { useMutation } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { useApi } from "@/app/api-context.ts";
import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";

import { AuthField, AuthHeader, AuthLayout } from "./AuthCard.tsx";
import { newPasswordSchema } from "./validation.ts";

export function ResetPasswordPage() {
  const api = useApi();
  const router = useRouter();
  const { t } = useTranslation();

  // The token comes after "#", and leaves the address bar as soon as it is read.
  const [token] = useState(() => new URLSearchParams(router.state.location.hash).get("token"));

  useEffect(() => {
    if (router.state.location.hash) router.history.replace("/reset-password");
  }, [router]);

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, TranslationKey>>({});

  const save = useMutation({
    mutationFn: (newPassword: string) =>
      api.confirmPasswordReset({ token: token ?? "", new_password: newPassword }),
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const found: Record<string, TranslationKey> = {};

    const checked = newPasswordSchema.safeParse(password);

    if (!checked.success) found["password"] = checked.error.issues[0]?.message as TranslationKey;

    if (password !== confirm) found["confirm"] = "validation.passwordMismatch";

    setErrors(found);

    if (Object.keys(found).length === 0) save.mutate(password);
  }

  const message = (key: TranslationKey | undefined) => (key ? t(key) : undefined);

  const newLink = (
    <p className="text-center text-14">
      <Link to="/forgot-password" className="font-extrabold text-accent-text">
        {t("auth.newPassword.askAgain")}
      </Link>
    </p>
  );

  const logIn = (
    <Button asChild size="lg" className="h-13 font-extrabold">
      <Link to="/login">{t("auth.reset.back")}</Link>
    </Button>
  );

  if (save.isSuccess) {
    return (
      <AuthLayout>
        <AuthHeader
          title={t("auth.newPassword.done")}
          description={t("auth.newPassword.doneText")}
        />

        {logIn}
      </AuthLayout>
    );
  }

  if (!token) {
    return (
      <AuthLayout>
        <AuthHeader
          title={t("auth.newPassword.title")}
          description={t("errors.invalid_reset_token")}
        />

        {newLink}
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <AuthHeader
        title={t("auth.newPassword.title")}
        description={t("auth.newPassword.description")}
      />

      <form className="flex flex-col gap-4.5" onSubmit={onSubmit} noValidate>
        {save.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{t(errorMessageKey(save.error))}</AlertDescription>
          </Alert>
        ) : null}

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

        <Button type="submit" size="lg" className="h-13 font-extrabold" disabled={save.isPending}>
          {save.isPending ? t("common.saving") : t("auth.newPassword.submit")}
        </Button>

        {newLink}
      </form>
    </AuthLayout>
  );
}
