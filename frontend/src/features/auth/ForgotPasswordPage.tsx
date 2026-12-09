import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button.tsx";
import type { TranslationKey } from "@/i18n/index.ts";
import { AuthField, AuthHeader, AuthLayout, AuthSwitch } from "./AuthCard.tsx";
import { emailSchema } from "./validation.ts";

/**
 * Password reset screen. The backend has no reset endpoint yet (docs/auth.md),
 * so this is a UI-only mock: after a valid email it shows the notice and sends
 * nothing.
 */
export function ForgotPasswordPage() {
  const { t } = useTranslation();

  const [email, setEmail] = useState("");
  const [error, setError] = useState<TranslationKey>();
  const [sent, setSent] = useState(false);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const parsed = emailSchema.safeParse(email);

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message as TranslationKey);
      setSent(false);

      return;
    }

    setError(undefined);
    setSent(true);
  }

  return (
    <AuthLayout>
      <AuthHeader title={t("auth.reset.title")} description={t("auth.reset.description")} />

      <form className="flex flex-col gap-4.5" onSubmit={onSubmit} noValidate>
        <AuthField
          id="reset-email"
          label={t("auth.email")}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={error ? t(error) : undefined}
        />

        {sent ? (
          <output className="block rounded-14 border border-accent-from/35 bg-accent-from/10 px-3.5 py-3 text-13 leading-normal text-chip-foreground">
            {t("auth.reset.notice")}
          </output>
        ) : null}

        <Button type="submit" size="lg" className="h-13 font-extrabold">
          {t("auth.reset.submit")}
        </Button>

        <AuthSwitch text={t("auth.reset.remember")} to="/login" label={t("auth.reset.back")} />
      </form>
    </AuthLayout>
  );
}
