import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useApi } from "@/app/api-context.ts";
import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { CurrencySelect } from "@/features/currencies/CurrencySelect.tsx";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey, fieldErrorKeys } from "@/lib/api-errors.ts";
import { AuthCard, FieldError } from "./AuthCard.tsx";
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
  const [baseCurrency, setBaseCurrency] = useState(DEFAULT_BASE_CURRENCY);
  const [errors, setErrors] = useState<Record<string, TranslationKey>>({});

  const register = useMutation({
    mutationFn: (input: { email: string; password: string; base_currency: string }) =>
      api.register(input),

    onSuccess: async (user) => {
      queryClient.setQueryData(meQueryKey, user);

      await router.navigate({ to: "/transactions" });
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

    if (!parsed.success) {
      setErrors(issuesByField(parsed.error));

      return;
    }

    setErrors({});
    register.mutate(parsed.data);
  }

  // Field-level messages are shown next to the fields; the banner covers the rest.
  const showBanner = register.isError && Object.keys(fieldErrorKeys(register.error)).length === 0;

  return (
    <AuthCard title={t("auth.register.title")} description={t("auth.register.description")}>
      <form className="grid gap-4" onSubmit={onSubmit} noValidate>
        {showBanner ? (
          <Alert variant="destructive">
            <AlertDescription>{t(errorMessageKey(register.error))}</AlertDescription>
          </Alert>
        ) : null}

        <div className="grid gap-1.5">
          <Label htmlFor="register-email">{t("auth.email")}</Label>
          <Input
            id="register-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "register-email-error" : undefined}
          />
          <FieldError id="register-email-error" messageKey={errors.email} />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="register-password">{t("auth.password")}</Label>
          <Input
            id="register-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={
              errors.password ? "register-password-error" : "register-password-hint"
            }
          />
          <p id="register-password-hint" className="text-xs text-muted-foreground">
            {t("auth.register.passwordHint")}
          </p>
          <FieldError id="register-password-error" messageKey={errors.password} />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="register-currency">{t("auth.register.baseCurrency")}</Label>
          <CurrencySelect
            id="register-currency"
            value={baseCurrency}
            onChange={setBaseCurrency}
            invalid={errors.base_currency !== undefined}
            {...(errors.base_currency ? { describedBy: "register-currency-error" } : {})}
          />
          <FieldError id="register-currency-error" messageKey={errors.base_currency} />
        </div>

        <Button type="submit" disabled={register.isPending}>
          {register.isPending ? t("auth.register.submitting") : t("auth.register.submit")}
        </Button>

        <p className="text-center text-sm text-muted-foreground">
          {t("auth.register.haveAccount")}{" "}
          <Link to="/login" className="font-medium text-foreground underline underline-offset-4">
            {t("auth.register.logIn")}
          </Link>
        </p>
      </form>
    </AuthCard>
  );
}
