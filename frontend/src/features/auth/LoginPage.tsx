import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link, useRouter } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useApi } from "@/app/api-context.ts";
import { safeRedirect } from "@/app/session.ts";
import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { AuthCard, FieldError } from "./AuthCard.tsx";
import { meQueryKey } from "./queries.ts";
import { issuesByField, loginFormSchema } from "./validation.ts";

const routeApi = getRouteApi("/login");

export function LoginPage() {
  const api = useApi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const search = routeApi.useSearch();
  const { t } = useTranslation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, TranslationKey>>({});

  const login = useMutation({
    mutationFn: (input: { email: string; password: string }) => api.login(input),

    onSuccess: async (user) => {
      queryClient.setQueryData(meQueryKey, user);

      await router.navigate({ href: safeRedirect(search.redirect) });
    },
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const parsed = loginFormSchema.safeParse({ email, password });

    if (!parsed.success) {
      setErrors(issuesByField(parsed.error));

      return;
    }

    setErrors({});
    login.mutate(parsed.data);
  }

  return (
    <AuthCard title={t("auth.login.title")} description={t("auth.login.description")}>
      <form className="grid gap-4" onSubmit={onSubmit} noValidate>
        {login.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{t(errorMessageKey(login.error))}</AlertDescription>
          </Alert>
        ) : null}

        <div className="grid gap-1.5">
          <Label htmlFor="login-email">{t("auth.email")}</Label>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "login-email-error" : undefined}
          />
          <FieldError id="login-email-error" messageKey={errors.email} />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="login-password">{t("auth.password")}</Label>
          <Input
            id="login-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? "login-password-error" : undefined}
          />
          <FieldError id="login-password-error" messageKey={errors.password} />
        </div>

        <Button type="submit" disabled={login.isPending}>
          {login.isPending ? t("auth.login.submitting") : t("auth.login.submit")}
        </Button>

        <p className="text-center text-sm text-muted-foreground">
          {t("auth.login.noAccount")}{" "}
          <Link to="/register" className="font-medium text-foreground underline underline-offset-4">
            {t("auth.login.createAccount")}
          </Link>
        </p>
      </form>
    </AuthCard>
  );
}
