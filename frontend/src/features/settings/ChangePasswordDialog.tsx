import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { ApiError } from "@/api/client.ts";
import { useApi } from "@/app/api-context.ts";
import { meQueryKey } from "@/features/auth/queries.ts";
import { newPasswordSchema } from "@/features/auth/validation.ts";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";

import { FormDialog } from "./SettingsParts.tsx";
import { serverErrors } from "./shared.tsx";

export function ChangePasswordDialog(props: {
  open: boolean;
  onOpenChange(open: boolean): void;
  onDone(): void;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const change = useMutation({
    mutationFn: (input: { current_password: string; new_password: string }) =>
      api.changePassword(input),

    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: meQueryKey });

      props.onDone();
    },
  });

  const wrongPassword =
    change.error instanceof ApiError && change.error.code === "invalid_password";

  const other = serverErrors(change.error);

  return (
    <FormDialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) change.reset();

        props.onOpenChange(open);
      }}
      title={t("settings.security.changePassword")}
      description={t("settings.security.passwordDescription")}
      submitLabel={t("common.save")}
      pendingLabel={t("common.saving")}
      pending={change.isPending}
      error={wrongPassword ? undefined : other.error}
      fieldErrors={
        wrongPassword ? { current_password: errorMessageKey(change.error) } : other.fieldErrors
      }
      fields={[
        {
          name: "current_password",
          label: t("settings.security.currentPassword"),
          type: "password",
          autoComplete: "current-password",
        },
        {
          name: "new_password",
          label: t("settings.security.newPassword"),
          type: "password",
          autoComplete: "new-password",
        },
        {
          name: "confirm",
          label: t("settings.security.confirmPassword"),
          type: "password",
          autoComplete: "new-password",
        },
      ]}
      validate={(values) => {
        const found: Record<string, TranslationKey> = {};

        const checked = newPasswordSchema.safeParse(values["new_password"]);

        if (!values["current_password"]) found["current_password"] = "validation.passwordRequired";

        if (!checked.success)
          found["new_password"] = checked.error.issues[0]?.message as TranslationKey;

        if (values["confirm"] !== values["new_password"])
          found["confirm"] = "validation.passwordMismatch";

        return found;
      }}
      onSubmit={(values) =>
        change.mutate({
          current_password: values["current_password"] ?? "",
          new_password: values["new_password"] ?? "",
        })
      }
    />
  );
}
