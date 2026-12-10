import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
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
import { meQueryKey, meQueryOptions } from "@/features/auth/queries.ts";
import { CurrencySelect } from "@/features/currencies/CurrencySelect.tsx";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { errorMessageKey, fieldErrorKeys } from "@/lib/api-errors.ts";
import { cn } from "@/lib/utils.ts";
import { activeLanguage, LANGUAGES } from "@/i18n/index.ts";
import { applyTheme, THEME_PREFERENCES } from "@/theme/theme.ts";
import { useThemePreference } from "@/theme/useTheme.ts";
import { ACTION_BUTTON, SettingRow, SettingsSection, SoonDialog } from "./SettingsParts.tsx";
import { timeZoneOptions } from "./time-zones.ts";

const SEGMENT_ITEM = "h-9 flex-none px-3.5 text-13";
const SEGMENT = "w-fit";

/** The three currencies of the design; any other one is picked in the select next to them. */
const MAIN_CURRENCIES = [
  { value: "UAH", label: "₴ UAH" },
  { value: "USD", label: "$ USD" },
  { value: "EUR", label: "€ EUR" },
] as const;

export function SettingsPage() {
  const { t } = useTranslation();
  const mobile = useLayout() === "mobile";
  const me = useQuery(meQueryOptions(useApi()));

  return (
    <div className={cn("grid gap-5", mobile ? "gap-3.5 pb-25" : "max-w-225")}>
      <header className={cn("grid gap-1", mobile && "px-1")}>
        <h1 className={cn("font-extrabold tracking-brand", mobile ? "text-26" : "text-28")}>
          {t("settings.title")}
        </h1>

        {mobile ? null : <p className="text-14 text-muted-foreground">{t("settings.subtitle")}</p>}
      </header>

      {mobile ? <MobileSections /> : null}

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

/** Mobile: the bottom bar has no room for every section, so the rest are reached from here. */
const MOBILE_SECTIONS = new Set(["/imports", "/monobank", "/categories"]);

export function MobileSections() {
  const { t } = useTranslation();

  return (
    <nav
      aria-label={t("settings.sections")}
      className="grid gap-1 rounded-22 border border-border bg-card p-2"
    >
      {NAV_ITEMS.filter((item) => MOBILE_SECTIONS.has(item.to)).map((item) => (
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

/** The name and e-mail cannot be changed yet; base currency and time zone can. */
function ProfileSection({ user }: { user: User }) {
  const { t } = useTranslation();

  const [soon, setSoon] = useState<"name" | "email" | undefined>();

  return (
    <SettingsSection title={t("settings.profile.title")}>
      <SettingRow title={t("settings.profile.name")} description={emailName(user.email)}>
        <Button variant="secondary" className={ACTION_BUTTON} onClick={() => setSoon("name")}>
          {t("settings.change")}
        </Button>
      </SettingRow>

      <SettingRow title={t("settings.profile.email")} description={user.email}>
        <Button variant="secondary" className={ACTION_BUTTON} onClick={() => setSoon("email")}>
          {t("settings.change")}
        </Button>
      </SettingRow>

      <BaseCurrencyRow user={user} />

      <TimeZoneRow user={user} />

      <SoonDialog
        open={soon === "name"}
        onOpenChange={(open) => setSoon(open ? "name" : undefined)}
        title={t("settings.profile.changeName")}
        description={t("settings.soonDescription")}
        confirmLabel={t("common.save")}
        fields={[{ id: "settings-name", label: t("settings.profile.name"), autoComplete: "name" }]}
      />

      <SoonDialog
        open={soon === "email"}
        onOpenChange={(open) => setSoon(open ? "email" : undefined)}
        title={t("settings.profile.changeEmail")}
        description={t("settings.soonDescription")}
        confirmLabel={t("common.save")}
        fields={[
          {
            id: "settings-email",
            label: t("settings.profile.email"),
            type: "email",
            autoComplete: "email",
          },
        ]}
      />
    </SettingsSection>
  );
}

/** The API has no display name; as in the sidebar it is the part of the e-mail before the @. */
function emailName(email: string): string {
  return email.split("@")[0] ?? email;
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

/** Password and sessions. Only signing out of this device is real. */
function SessionSection({ user }: { user: User | undefined }) {
  const api = useApi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const [soon, setSoon] = useState<"password" | "everywhere" | undefined>();
  const [everywhereNote, setEverywhereNote] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);

    await api.logout();
    queryClient.clear();

    await router.navigate({ to: "/login" });
  }

  return (
    <SettingsSection title={t("settings.security.title")}>
      {user ? (
        <SettingRow
          title={t("settings.security.password")}
          description={t("settings.security.passwordHint")}
        >
          <Button variant="secondary" className={ACTION_BUTTON} onClick={() => setSoon("password")}>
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
          note={everywhereNote ? <SoonNote /> : null}
        >
          <Button
            variant="secondary"
            className={ACTION_BUTTON}
            onClick={() => setSoon("everywhere")}
          >
            {t("settings.security.everywhereAction")}
          </Button>
        </SettingRow>
      ) : null}

      <SoonDialog
        open={soon === "password"}
        onOpenChange={(open) => setSoon(open ? "password" : undefined)}
        title={t("settings.security.changePassword")}
        description={t("settings.soonDescription")}
        confirmLabel={t("common.save")}
        fields={[
          {
            id: "settings-password-current",
            label: t("settings.security.currentPassword"),
            type: "password",
            autoComplete: "current-password",
          },
          {
            id: "settings-password-new",
            label: t("settings.security.newPassword"),
            type: "password",
            autoComplete: "new-password",
          },
        ]}
      />

      <ConfirmDialog
        open={soon === "everywhere"}
        onOpenChange={(open) => setSoon(open ? "everywhere" : undefined)}
        title={t("settings.security.everywhereTitle")}
        description={t("settings.security.everywhereText")}
        confirmLabel={t("settings.security.everywhereAction")}
        onConfirm={() => setEverywhereNote(true)}
      />
    </SettingsSection>
  );
}

/** Export and account deletion: neither exists on the server, so both only explain that. */
function DataSection() {
  const { t } = useTranslation();

  const [exportNote, setExportNote] = useState(false);
  const [deleteNote, setDeleteNote] = useState(false);
  const [confirming, setConfirming] = useState(false);

  return (
    <SettingsSection title={t("settings.data.title")}>
      <SettingRow
        title={t("settings.data.export")}
        description={t("settings.data.exportHint")}
        note={exportNote ? <SoonNote /> : null}
      >
        <Button variant="secondary" className={ACTION_BUTTON} onClick={() => setExportNote(true)}>
          {t("settings.data.exportAction")}
        </Button>
      </SettingRow>

      <SettingRow
        title={t("settings.data.delete")}
        description={t("settings.data.deleteHint")}
        note={deleteNote ? <SoonNote /> : null}
      >
        <Button
          variant="destructive"
          className="h-10 rounded-12 px-4 text-14"
          onClick={() => setConfirming(true)}
        >
          {t("settings.data.delete")}
        </Button>
      </SettingRow>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("settings.data.deleteTitle")}
        description={t("settings.data.deleteText")}
        confirmLabel={t("settings.data.delete")}
        typedConfirmation
        onConfirm={() => setDeleteNote(true)}
      />
    </SettingsSection>
  );
}

/** Shown after pressing something the server cannot do yet. Nothing was changed. */
function SoonNote(): ReactNode {
  const { t } = useTranslation();

  return (
    <output className="text-13 leading-normal text-muted-foreground">{t("settings.soon")}</output>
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
      // Days change with the zone, so every total does too.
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
