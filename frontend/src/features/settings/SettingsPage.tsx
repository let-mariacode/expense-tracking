import { useState, type FormEvent, type ReactNode } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { ApiError } from "@/api/client.ts";
import type { User } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { NAV_ITEMS } from "@/app/layouts/nav-items.ts";
import { useLayout } from "@/app/layouts/use-layout.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { Segmented } from "@/components/ui/segmented.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { analyticsQueryKey } from "@/features/analytics/queries.ts";
import { EmailConfirmation } from "@/features/auth/EmailConfirmation.tsx";
import { meQueryKey, meQueryOptions, passwordResetQueryOptions } from "@/features/auth/queries.ts";
import { newPasswordSchema, emailSchema } from "@/features/auth/validation.ts";
import { CurrencySelect } from "@/features/currencies/CurrencySelect.tsx";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { monobankQueryOptions } from "@/features/monobank/queries.ts";
import type { TranslationKey } from "@/i18n/index.ts";
import { activeLanguage, LANGUAGES } from "@/i18n/index.ts";
import { errorMessageKey, fieldErrorKeys } from "@/lib/api-errors.ts";
import { downloadJson, exportFilename } from "@/lib/download.ts";
import { mailLanguage } from "@/lib/mail-language.ts";
import { cn } from "@/lib/utils.ts";
import { applyTheme, THEME_PREFERENCES } from "@/theme/theme.ts";
import { useThemePreference } from "@/theme/useTheme.ts";

import { ACTION_BUTTON, FormDialog, SettingRow, SettingsSection } from "./SettingsParts.tsx";
import { timeZoneOptions } from "./time-zones.ts";

const SEGMENT_ITEM = "h-9 flex-none px-3.5 text-13";
const SEGMENT = "w-fit";

const MAIN_CURRENCIES = [
  { value: "UAH", label: "₴ UAH" },
  { value: "USD", label: "$ USD" },
  { value: "EUR", label: "€ EUR" },
] as const;

export function SettingsPage() {
  const { t } = useTranslation();

  const mobile = useLayout() === "mobile";

  const api = useApi();

  const me = useQuery(meQueryOptions(api));

  const monobank = useQuery(monobankQueryOptions(api)).data?.available !== false;

  return (
    <div className={cn("grid grid-cols-1 gap-5", mobile ? "gap-3.5 pb-25" : "max-w-225")}>
      <header className={cn("grid gap-1", mobile && "px-1")}>
        <h1 className={cn("font-extrabold tracking-brand", mobile ? "text-26" : "text-28")}>
          {t("settings.title")}
        </h1>

        {mobile ? null : <p className="text-14 text-muted-foreground">{t("settings.subtitle")}</p>}
      </header>

      {mobile ? <MobileSections monobank={monobank} /> : null}

      {me.isPending ? <SettingsSkeleton /> : null}

      {me.isError ? (
        <>
          <ErrorNotice
            message="profile.loadError"
            detail={errorMessageKey(me.error)}
            onRetry={() => void me.refetch()}
          />

          <AppearanceSection />

          <SessionSection user={undefined} />
        </>
      ) : null}

      {me.data ? (
        <>
          <ProfileSection user={me.data} />

          <AppearanceSection />

          <SessionSection user={me.data} />

          <DataSection />
        </>
      ) : null}
    </div>
  );
}

const MOBILE_SECTIONS = new Set(["/wallets", "/imports", "/monobank", "/categories"]);

export function MobileSections({ monobank = true }: { monobank?: boolean }) {
  const { t } = useTranslation();

  return (
    <nav
      aria-label={t("settings.sections")}
      className="grid gap-1 rounded-22 border border-border bg-card p-2"
    >
      {NAV_ITEMS.filter(
        (item) => MOBILE_SECTIONS.has(item.to) && (monobank || item.to !== "/monobank"),
      ).map((item) => (
        <Link
          key={item.to}
          to={item.to}
          className="flex items-center gap-3 rounded-14 px-3 py-3 text-15 font-semibold outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring"
        >
          <item.icon className="size-5 text-accent-icon" />

          {t(item.label)}
        </Link>
      ))}
    </nav>
  );
}

function SettingsSkeleton() {
  const { t } = useTranslation();

  return (
    <div className="grid gap-5" aria-busy="true">
      <output className="sr-only">{t("profile.loading")}</output>

      {[0, 1, 2].map((index) => (
        <Skeleton key={index} className="h-44 rounded-24" />
      ))}
    </div>
  );
}

function ProfileSection({ user }: { user: User }) {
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

function serverErrors(error: unknown) {
  const fields = fieldErrorKeys(error);

  return {
    fieldErrors: fields,
    error: Object.keys(fields).length === 0 && error ? errorMessageKey(error) : undefined,
  };
}

function ChangeNameDialog(props: {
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

function ChangeEmailDialog(props: {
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

function SavedNote({ children }: { children: ReactNode }) {
  return <output className="text-13 leading-normal text-muted-foreground">{children}</output>;
}

function AppearanceSection() {
  const { t, i18n } = useTranslation();
  const preference = useThemePreference();
  const display = useDisplayCurrency();

  const isMain = MAIN_CURRENCIES.some((option) => option.value === display.currency);

  return (
    <SettingsSection title={t("settings.appearance.title")}>
      <SettingRow
        title={t("settings.appearance.theme")}
        description={t("settings.appearance.themeHint")}
      >
        <Segmented
          aria-label={t("theme.label")}
          className={SEGMENT}
          itemClassName={SEGMENT_ITEM}
          value={preference}
          onValueChange={applyTheme}
          options={THEME_PREFERENCES.map((value) => ({ value, label: t(`theme.${value}`) }))}
        />
      </SettingRow>

      <SettingRow
        title={t("settings.appearance.language")}
        description={t("settings.appearance.languageHint")}
      >
        <Segmented
          aria-label={t("language.label")}
          className={SEGMENT}
          itemClassName={SEGMENT_ITEM}
          value={activeLanguage(i18n)}
          onValueChange={(language) => void i18n.changeLanguage(language)}
          options={LANGUAGES.map((value) => ({ value, label: t(`language.${value}`) }))}
        />
      </SettingRow>

      {display.currency ? (
        <SettingRow
          title={t("settings.appearance.currency")}
          description={t("settings.appearance.currencyHint")}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              aria-label={t("settings.appearance.currency")}
              className={SEGMENT}
              itemClassName={SEGMENT_ITEM}
              value={isMain ? display.currency : ""}
              onValueChange={display.choose}
              options={MAIN_CURRENCIES}
            />

            <label htmlFor="display-currency" className="sr-only">
              {t("currencies.display")}
            </label>

            <div className="w-28">
              <CurrencySelect
                id="display-currency"
                value={display.currency}
                onChange={display.choose}
                compact
              />
            </div>
          </div>
        </SettingRow>
      ) : null}
    </SettingsSection>
  );
}

function SessionSection({ user }: { user: User | undefined }) {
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

function ChangePasswordDialog(props: {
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
      // The server drops a change of e-mail that was waiting for its code.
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

function DataSection() {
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

function BaseCurrencyRow({ user }: { user: User }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const [currency, setCurrency] = useState(user.base_currency);

  const update = useMutation({
    mutationFn: (baseCurrency: string) => api.updateMe({ base_currency: baseCurrency }),

    onSuccess: (updated) => {
      queryClient.setQueryData(meQueryKey, updated);
    },
  });

  const unchanged = currency === user.base_currency;
  const fieldError = update.isError ? fieldErrorKeys(update.error).base_currency : undefined;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!unchanged) update.mutate(currency);
  }

  return (
    <SettingRow
      title={t("profile.baseCurrency.title")}
      description={t("profile.baseCurrency.description")}
      note={
        update.isError ? (
          <ErrorNotice message={fieldError ?? errorMessageKey(update.error)} />
        ) : update.isSuccess && unchanged ? (
          <output className="text-13 text-muted-foreground">
            {t("profile.baseCurrency.updated", { currency: user.base_currency })}
          </output>
        ) : null
      }
    >
      <form className="flex items-center gap-2" onSubmit={onSubmit}>
        <label htmlFor="profile-currency" className="sr-only">
          {t("profile.baseCurrency.label")}
        </label>

        <div className="w-40">
          <CurrencySelect
            id="profile-currency"
            value={currency}
            onChange={(code) => {
              setCurrency(code);
              update.reset();
            }}
            disabled={update.isPending}
            invalid={update.isError}
          />
        </div>

        <Button
          type="submit"
          variant="secondary"
          className={ACTION_BUTTON}
          disabled={unchanged || update.isPending}
        >
          {update.isPending ? t("common.saving") : t("common.save")}
        </Button>
      </form>
    </SettingRow>
  );
}

function TimeZoneRow({ user }: { user: User }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const [timezone, setTimezone] = useState(user.timezone);

  const update = useMutation({
    mutationFn: (value: string) => api.updateMe({ timezone: value }),

    onSuccess: (updated) => {
      queryClient.setQueryData(meQueryKey, updated);
      void queryClient.invalidateQueries({ queryKey: analyticsQueryKey });
    },
  });

  const unchanged = timezone === user.timezone;
  const fieldError = update.isError ? fieldErrorKeys(update.error).timezone : undefined;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!unchanged) update.mutate(timezone);
  }

  return (
    <SettingRow
      title={t("profile.timezone.title")}
      description={t("profile.timezone.description")}
      note={
        update.isError ? (
          <ErrorNotice message={fieldError ?? errorMessageKey(update.error)} />
        ) : update.isSuccess && unchanged ? (
          <output className="text-13 text-muted-foreground">
            {t("profile.timezone.updated", { timezone: user.timezone })}
          </output>
        ) : null
      }
    >
      <form className="flex items-center gap-2" onSubmit={onSubmit}>
        <label htmlFor="profile-timezone" className="sr-only">
          {t("profile.timezone.label")}
        </label>

        <NativeSelect
          id="profile-timezone"
          className="w-52"
          value={timezone}
          disabled={update.isPending}
          aria-invalid={update.isError ? true : undefined}
          onChange={(event) => {
            setTimezone(event.target.value);
            update.reset();
          }}
        >
          {timeZoneOptions(user.timezone).map((zone) => (
            <NativeSelectOption key={zone} value={zone}>
              {zone}
            </NativeSelectOption>
          ))}
        </NativeSelect>

        <Button
          type="submit"
          variant="secondary"
          className={ACTION_BUTTON}
          disabled={unchanged || update.isPending}
        >
          {update.isPending ? t("common.saving") : t("common.save")}
        </Button>
      </form>
    </SettingRow>
  );
}

function AiSuggestionsRow({ user }: { user: User }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const update = useMutation({
    mutationFn: (value: boolean) => api.updateMe({ ai_suggestions: value }),

    onSuccess: (updated) => {
      queryClient.setQueryData(meQueryKey, updated);
    },
  });

  return (
    <SettingRow
      title={t("profile.aiSuggestions.title")}
      description={t("profile.aiSuggestions.description")}
      note={update.isError ? <ErrorNotice message={errorMessageKey(update.error)} /> : null}
    >
      <Segmented
        aria-label={t("profile.aiSuggestions.title")}
        className={SEGMENT}
        itemClassName={SEGMENT_ITEM}
        value={user.ai_suggestions ? "on" : "off"}
        onValueChange={(value) => {
          if (!update.isPending) update.mutate(value === "on");
        }}
        options={[
          { value: "on", label: t("profile.aiSuggestions.on") },
          { value: "off", label: t("profile.aiSuggestions.off") },
        ]}
      />
    </SettingRow>
  );
}
