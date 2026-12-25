import { useState, type FormEvent } from "react";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, useRouter } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { useApi } from "@/app/api-context.ts";
import { safeRedirect } from "@/app/session.ts";
import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";

import { AuthField, AuthHeader, AuthLayout, AuthLink, AuthSwitch } from "./AuthCard.tsx";
import { accountRestoredKey, meQueryKey } from "./queries.ts";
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

    onSuccess: async ({ user, restored }) => {
      queryClient.setQueryData(meQueryKey, user);
      queryClient.setQueryData(accountRestoredKey, restored);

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

  const message = (key: TranslationKey | undefined) => (key ? t(key) : undefined);

  return (
    <AuthLayout>
      <AuthHeader title={t("auth.login.title")} description={t("auth.login.description")} />

      <form className="flex flex-col gap-4.5" onSubmit={onSubmit} noValidate>
        {login.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{t(errorMessageKey(login.error))}</AlertDescription>
          </Alert>
        ) : null}

        <AuthField
          id="login-email"
          label={t("auth.email")}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={message(errors.email)}
        />

        <AuthField
          id="login-password"
          label={t("auth.password")}
          aside={<AuthLink to="/forgot-password">{t("auth.login.forgot")}</AuthLink>}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={message(errors.password)}
        />

        <Button type="submit" size="lg" className="h-13 font-extrabold" disabled={login.isPending}>
          {login.isPending ? t("auth.login.submitting") : t("auth.login.submit")}
        </Button>

        <AuthSwitch
          text={t("auth.login.noAccount")}
          to="/register"
          label={t("auth.login.createAccount")}
        />
      </form>
    </AuthLayout>
  );
}
