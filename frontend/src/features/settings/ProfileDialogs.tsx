import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { ApiError } from "@/api/client.ts";
import type { User } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { meQueryKey, passwordResetQueryOptions } from "@/features/auth/queries.ts";
import { emailSchema } from "@/features/auth/validation.ts";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { mailLanguage } from "@/lib/mail-language.ts";

import { FormDialog } from "./SettingsParts.tsx";
import { serverErrors } from "./shared.tsx";

export function ChangeNameDialog(props: {
  user: User;
  open: boolean;
  onOpenChange(open: boolean): void;
  onDone(): void;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const update = useMutation({
    mutationFn: (name: string | null) => api.updateMe({ name }),

    onSuccess: (updated) => {
      queryClient.setQueryData(meQueryKey, updated);
      props.onDone();
    },
  });

  return (
    <FormDialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) update.reset();

        props.onOpenChange(open);
      }}
      title={t("settings.profile.changeName")}
      description={t("settings.profile.nameDescription")}
      submitLabel={t("common.save")}
      pendingLabel={t("common.saving")}
      pending={update.isPending}
      {...serverErrors(update.error)}
      fields={[
        {
          name: "name",
          label: t("settings.profile.name"),
          autoComplete: "name",
          initial: props.user.name ?? "",
          hint: t("settings.profile.nameHint"),
          maxLength: 100,
        },
      ]}
      validate={(values) =>
        (values["name"] ?? "").trim().length > 100 ? { name: "validation.nameInvalid" } : {}
      }
      onSubmit={(values) => update.mutate((values["name"] ?? "").trim() || null)}
    />
  );
}

export function ChangeEmailDialog(props: {
  open: boolean;
  onOpenChange(open: boolean): void;
  onDone(): void;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();

  const mail = useQuery(passwordResetQueryOptions(api));

  const update = useMutation({
    mutationFn: (input: { email: string; current_password: string }) =>
      api.changeEmail({ ...input, language: mailLanguage(i18n.language) }),

    onSuccess: (updated) => {
      queryClient.setQueryData(meQueryKey, updated);
      props.onDone();
    },
  });

  return (
    <FormDialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) update.reset();

        props.onOpenChange(open);
      }}
      title={t("settings.profile.changeEmail")}
      description={t(
        mail.data?.available
          ? "settings.profile.emailCodeDescription"
          : "settings.profile.emailDescription",
      )}
      submitLabel={t("common.save")}
      pendingLabel={t("common.saving")}
      pending={update.isPending}
      {...emailErrors(update.error)}
      fields={[
        { name: "email", label: t("auth.email"), type: "email", autoComplete: "email" },
        {
          name: "current_password",
          label: t("settings.security.currentPassword"),
          type: "password",
          autoComplete: "current-password",
        },
      ]}
      validate={(values) => {
        const found: Record<string, TranslationKey> = {};

        if (!emailSchema.safeParse(values["email"]).success)
          found["email"] = "validation.emailInvalid";

        if (!values["current_password"]) found["current_password"] = "validation.passwordRequired";

        return found;
      }}
      onSubmit={(values) =>
        update.mutate({
          email: emailSchema.parse(values["email"]),
          current_password: values["current_password"] ?? "",
        })
      }
    />
  );
}

function emailErrors(error: unknown) {
  if (error instanceof ApiError && error.code === "email_taken") {
    return { fieldErrors: { email: errorMessageKey(error) }, error: undefined };
  }

  if (error instanceof ApiError && error.code === "invalid_password") {
    return { fieldErrors: { current_password: errorMessageKey(error) }, error: undefined };
  }

  return serverErrors(error);
}
