import { useEffect, useState } from "react";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { useApi } from "@/app/api-context.ts";
import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { mailLanguage } from "@/lib/mail-language.ts";

import { AuthHeader, AuthLayout } from "./AuthCard.tsx";
import { meQueryKey } from "./queries.ts";

export function VerifyEmailPage() {
  const api = useApi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();

  const [token] = useState(() => new URLSearchParams(router.state.location.hash).get("token"));

  useEffect(() => {
    if (router.state.location.hash) router.history.replace("/verify-email");
  }, [router]);

  // Confirmed by a press, so that a mail scanner that opens links changes nothing.
  const confirm = useMutation({
    mutationFn: () =>
      api.verifyEmail({ token: token ?? "", language: mailLanguage(i18n.language) }),

    onSuccess: () => queryClient.invalidateQueries({ queryKey: meQueryKey }),
  });

  const open = (
    <Button asChild size="lg" className="h-13 font-extrabold">
      <Link to="/">{t("auth.verify.open")}</Link>
    </Button>
  );

  if (confirm.isSuccess || !token) {
    return (
      <AuthLayout>
        <AuthHeader
          title={token ? t("auth.verify.done") : t("auth.verify.title")}
          description={token ? t("auth.verify.doneText") : t("errors.invalid_verification_token")}
        />

        {open}
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <AuthHeader title={t("auth.verify.title")} description={t("auth.verify.description")} />

      {confirm.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{t(errorMessageKey(confirm.error))}</AlertDescription>
        </Alert>
      ) : null}

      <Button
        size="lg"
        className="h-13 font-extrabold"
        disabled={confirm.isPending}
        onClick={() => confirm.mutate()}
      >
        {t("auth.verify.submit")}
      </Button>
    </AuthLayout>
  );
}
