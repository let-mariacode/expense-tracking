import { useState } from "react";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { ApiError } from "@/api/client.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { downloadJson, exportFilename } from "@/lib/download.ts";

import { ACTION_BUTTON, FormDialog, SettingRow, SettingsSection } from "./SettingsParts.tsx";
import { serverErrors, SavedNote } from "./shared.tsx";

export function DataSection() {
  const api = useApi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const [deleting, setDeleting] = useState(false);
  const [saved, setSaved] = useState<string | undefined>();

  const word = t("ui.confirmationWord");

  const exportData = useMutation({
    mutationFn: async () => {
      const data = await api.exportData();

      const filename = exportFilename();

      downloadJson(data, filename);

      return filename;
    },

    onSuccess: setSaved,
  });

  const remove = useMutation({
    mutationFn: (password: string) => api.deleteAccount({ current_password: password }),

    onSuccess: async () => {
      queryClient.clear();

      await router.navigate({ to: "/login" });
    },
  });

  const wrongPassword =
    remove.error instanceof ApiError && remove.error.code === "invalid_password";

  const other = serverErrors(remove.error);

  return (
    <SettingsSection title={t("settings.data.title")}>
      <SettingRow
        title={t("settings.data.export")}
        description={t("settings.data.exportHint")}
        note={
          exportData.isError ? (
            <ErrorNotice message={errorMessageKey(exportData.error)} />
          ) : saved ? (
            <SavedNote>{t("settings.data.exportDone", { name: saved })}</SavedNote>
          ) : null
        }
      >
        <Button
          variant="secondary"
          className={ACTION_BUTTON}
          disabled={exportData.isPending}
          onClick={() => {
            setSaved(undefined);
            exportData.mutate();
          }}
        >
          {exportData.isPending ? t("settings.data.exporting") : t("settings.data.exportAction")}
        </Button>
      </SettingRow>

      <SettingRow title={t("settings.data.delete")} description={t("settings.data.deleteHint")}>
        <Button
          variant="destructive"
          className="h-10 rounded-12 px-4 text-14"
          onClick={() => setDeleting(true)}
        >
          {t("settings.data.delete")}
        </Button>
      </SettingRow>

      <FormDialog
        open={deleting}
        onOpenChange={(open) => {
          if (!open) remove.reset();

          setDeleting(open);
        }}
        tone="danger"
        title={t("settings.data.deleteTitle")}
        description={t("settings.data.deleteText")}
        submitLabel={t("settings.data.delete")}
        pendingLabel={t("settings.data.deleting")}
        pending={remove.isPending}
        error={wrongPassword ? undefined : other.error}
        fieldErrors={
          wrongPassword ? { current_password: errorMessageKey(remove.error) } : other.fieldErrors
        }
        fields={[
          {
            name: "current_password",
            label: t("settings.security.currentPassword"),
            type: "password",
            autoComplete: "current-password",
          },
          {
            name: "confirmation",
            label: t("ui.confirmationLabel"),
            placeholder: word,
          },
        ]}
        canSubmit={(values) =>
          (values["current_password"] ?? "") !== "" &&
          (values["confirmation"] ?? "").trim() === word
        }
        validate={(values) =>
          (values["confirmation"] ?? "").trim() === word
            ? {}
            : { confirmation: "settings.data.confirmMismatch" }
        }
        onSubmit={(values) => remove.mutate(values["current_password"] ?? "")}
      />
    </SettingsSection>
  );
}
