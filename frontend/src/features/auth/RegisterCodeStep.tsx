import { useState, type FormEvent } from "react";

import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";

import { AuthField, AuthHeader, AuthLayout } from "./AuthCard.tsx";
import { codeSchema } from "./validation.ts";

/** The second step of registration: the account is made once the mailed code is typed in. */
export function RegisterCodeStep(props: {
  email: string;
  error: unknown;
  pending: boolean;
  resent: boolean;
  onSubmit(code: string): void;
  onResend(): void;
  onBack(): void;
}) {
  const { t } = useTranslation();

  const [code, setCode] = useState("");
  const [invalid, setInvalid] = useState<TranslationKey>();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const parsed = codeSchema.safeParse(code);

    if (!parsed.success) {
      setInvalid(parsed.error.issues[0]?.message as TranslationKey);

      return;
    }

    setInvalid(undefined);
    props.onSubmit(parsed.data);
  }

  return (
    <AuthLayout>
      <AuthHeader
        title={t("auth.register.codeTitle")}
        description={t("auth.register.codeText", { email: props.email })}
      />

      <form className="flex flex-col gap-4.5" onSubmit={onSubmit} noValidate>
        {props.error ? (
          <Alert variant="destructive">
            <AlertDescription>{t(errorMessageKey(props.error))}</AlertDescription>
          </Alert>
        ) : null}

        <AuthField
          id="register-code"
          label={t("auth.code.label")}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          hint={t("auth.code.hint")}
          error={invalid ? t(invalid) : undefined}
        />

        {props.resent ? <output className="text-13">{t("auth.code.sent")}</output> : null}

        <Button type="submit" size="lg" className="h-13 font-extrabold" disabled={props.pending}>
          {t("auth.register.codeSubmit")}
        </Button>

        <Button type="button" variant="secondary" disabled={props.pending} onClick={props.onResend}>
          {t("auth.code.resend")}
        </Button>

        <Button type="button" variant="secondary" onClick={props.onBack}>
          {t("auth.code.otherEmail")}
        </Button>
      </form>
    </AuthLayout>
  );
}
