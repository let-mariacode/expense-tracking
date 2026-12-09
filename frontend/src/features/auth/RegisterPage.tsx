import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useApi } from "@/app/api-context.ts";
import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import { CurrencySelect } from "@/features/currencies/CurrencySelect.tsx";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey, fieldErrorKeys } from "@/lib/api-errors.ts";
import { AuthField, AuthHeader, AuthLayout, AuthSwitch, FieldError } from "./AuthCard.tsx";
import { meQueryKey } from "./queries.ts";
import { issuesByField, registerFormSchema } from "./validation.ts";

/** The backend's default base currency (docs/auth.md). */
const DEFAULT_BASE_CURRENCY = "UAH";

export function RegisterPage() {
  const api = useApi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [baseCurrency, setBaseCurrency] = useState(DEFAULT_BASE_CURRENCY);
  const [errors, setErrors] = useState<Record<string, TranslationKey>>({});

  const register = useMutation({
    mutationFn: (input: { email: string; password: string; base_currency: string }) =>
      api.register(input),

    onSuccess: async (user) => {
      queryClient.setQueryData(meQueryKey, user);

      await router.navigate({ to: "/welcome" });
    },

    onError: (error) => setErrors(fieldErrorKeys(error)),
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const parsed = registerFormSchema.safeParse({
      email,
      password,
      base_currency: baseCurrency,
    });

    const found: Record<string, TranslationKey> = parsed.success ? {} : issuesByField(parsed.error);

    // Checked here only; the backend never sees the repeated password.
    if (password !== confirm) found["confirm"] = "validation.passwordMismatch";

    if (!parsed.success || Object.keys(found).length > 0) {
      setErrors(found);

      return;
    }

    setErrors({});
    register.mutate(parsed.data);
  }

  // Field-level messages are shown next to the fields; the banner covers the rest.
  const showBanner = register.isError && Object.keys(fieldErrorKeys(register.error)).length === 0;

  const message = (key: TranslationKey | undefined) => (key ? t(key) : undefined);

  return (
    <AuthLayout>
      <AuthHeader title={t("auth.register.title")} description={t("auth.register.description")} />

      <form className="flex flex-col gap-4.5" onSubmit={onSubmit} noValidate>
        {showBanner ? (
          <Alert variant="destructive">
            <AlertDescription>{t(errorMessageKey(register.error))}</AlertDescription>
          </Alert>
        ) : null}

        <AuthField
          id="register-email"
          label={t("auth.email")}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={message(errors.email)}
        />

        <AuthField
          id="register-password"
          label={t("auth.password")}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          hint={t("auth.register.passwordHint")}
          error={message(errors.password)}
        />

        <AuthField
          id="register-confirm"
          label={t("auth.register.confirmPassword")}
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          error={message(errors["confirm"])}
        />

        {/* Not in the mockup, but the API needs a base currency: kept, defaulting to UAH. */}
        <div className="grid gap-1.5">
          <label
            htmlFor="register-currency"
            className="text-13 font-semibold text-muted-foreground"
          >
            {t("auth.register.baseCurrency")}
          </label>
          <CurrencySelect
            id="register-currency"
            value={baseCurrency}
            onChange={setBaseCurrency}
            invalid={errors.base_currency !== undefined}
            {...(errors.base_currency ? { describedBy: "register-currency-error" } : {})}
          />
          <FieldError id="register-currency-error" messageKey={errors.base_currency} />
        </div>

        <Button
          type="submit"
          size="lg"
          className="h-13 font-extrabold"
          disabled={register.isPending}
        >
          {register.isPending ? t("auth.register.submitting") : t("auth.register.submit")}
        </Button>

        <AuthSwitch
          text={t("auth.register.haveAccount")}
          to="/login"
          label={t("auth.register.logIn")}
        />
      </form>
    </AuthLayout>
  );
}
