import { useState } from "react";

import { useTranslation } from "react-i18next";

import type { User } from "@/api/schemas.ts";
import { Button } from "@/components/ui/button.tsx";
import { EmailConfirmation } from "@/features/auth/EmailConfirmation.tsx";

import { ChangeNameDialog, ChangeEmailDialog } from "./ProfileDialogs.tsx";
import { BaseCurrencyRow, TimeZoneRow, AiSuggestionsRow } from "./ProfileRows.tsx";
import { ACTION_BUTTON, SettingRow, SettingsSection } from "./SettingsParts.tsx";
import { SavedNote } from "./shared.tsx";

export function ProfileSection({ user }: { user: User }) {
  const { t } = useTranslation();

  const [dialog, setDialog] = useState<"name" | "email" | undefined>();
  const [note, setNote] = useState<string | undefined>();

  return (
    <SettingsSection title={t("settings.profile.title")}>
      <SettingRow
        title={t("settings.profile.name")}
        description={displayName(user)}
        note={note === "name" ? <SavedNote>{t("settings.profile.nameSaved")}</SavedNote> : null}
      >
        <Button variant="secondary" className={ACTION_BUTTON} onClick={() => setDialog("name")}>
          {t("settings.change")}
        </Button>
      </SettingRow>

      <SettingRow
        title={t("settings.profile.email")}
        description={user.email}
        note={
          user.pending_email ? (
            <div className="text-13 leading-normal">
              <EmailConfirmation key={user.pending_email} user={user} />
            </div>
          ) : note === "email" ? (
            <SavedNote>{t("settings.profile.emailChanged", { email: user.email })}</SavedNote>
          ) : null
        }
      >
        <Button variant="secondary" className={ACTION_BUTTON} onClick={() => setDialog("email")}>
          {t("settings.change")}
        </Button>
      </SettingRow>

      <BaseCurrencyRow user={user} />

      <TimeZoneRow user={user} />

      <AiSuggestionsRow user={user} />

      <ChangeNameDialog
        user={user}
        open={dialog === "name"}
        onOpenChange={(open) => setDialog(open ? "name" : undefined)}
        onDone={() => {
          setNote("name");
          setDialog(undefined);
        }}
      />

      <ChangeEmailDialog
        open={dialog === "email"}
        onOpenChange={(open) => setDialog(open ? "email" : undefined)}
        onDone={() => {
          setNote("email");
          setDialog(undefined);
        }}
      />
    </SettingsSection>
  );
}

function displayName(user: User): string {
  return user.name ?? user.email.split("@")[0] ?? user.email;
}
