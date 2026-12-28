import { useState } from "react";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import type { User } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { errorMessageKey } from "@/lib/api-errors.ts";

import { ChangePasswordDialog } from "./ChangePasswordDialog.tsx";
import { ACTION_BUTTON, SettingRow, SettingsSection } from "./SettingsParts.tsx";
import { SavedNote } from "./shared.tsx";

export function SessionSection({ user }: { user: User | undefined }) {
  const api = useApi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const [dialog, setDialog] = useState<"password" | "everywhere" | undefined>();
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  async function leave() {
    queryClient.clear();

    await router.navigate({ to: "/login" });
  }

  async function logout() {
    setLoggingOut(true);

    await api.logout();
    await leave();
  }

  const everywhere = useMutation({
    mutationFn: () => api.logoutEverywhere(),
    onSuccess: leave,
  });

  return (
    <SettingsSection title={t("settings.security.title")}>
      {user ? (
        <SettingRow
          title={t("settings.security.password")}
          description={t("settings.security.passwordHint")}
          note={
            passwordChanged ? <SavedNote>{t("settings.security.passwordChanged")}</SavedNote> : null
          }
        >
          <Button
            variant="secondary"
            className={ACTION_BUTTON}
            onClick={() => setDialog("password")}
          >
            {t("settings.security.changePassword")}
          </Button>
        </SettingRow>
      ) : null}

      <SettingRow
        title={t("settings.security.signOut")}
        description={t("settings.security.signOutHint")}
      >
        <Button
          variant="secondary"
          className={ACTION_BUTTON}
          disabled={loggingOut}
          onClick={() => void logout()}
        >
          {loggingOut ? t("nav.loggingOut") : t("nav.logout")}
        </Button>
      </SettingRow>

      {user ? (
        <SettingRow
          title={t("settings.security.everywhere")}
          description={t("settings.security.everywhereHint")}
          note={
            everywhere.isError ? <ErrorNotice message={errorMessageKey(everywhere.error)} /> : null
          }
        >
          <Button
            variant="secondary"
            className={ACTION_BUTTON}
            disabled={everywhere.isPending}
            onClick={() => {
              everywhere.reset();
              setDialog("everywhere");
            }}
          >
            {t("settings.security.everywhereAction")}
          </Button>
        </SettingRow>
      ) : null}

      <ChangePasswordDialog
        open={dialog === "password"}
        onOpenChange={(open) => setDialog(open ? "password" : undefined)}
        onDone={() => {
          setPasswordChanged(true);
          setDialog(undefined);
        }}
      />

      <ConfirmDialog
        open={dialog === "everywhere"}
        onOpenChange={(open) => setDialog(open ? "everywhere" : undefined)}
        title={t("settings.security.everywhereTitle")}
        description={t("settings.security.everywhereText")}
        confirmLabel={t("settings.security.everywhereAction")}
        onConfirm={() => everywhere.mutate()}
      />
    </SettingsSection>
  );
}
