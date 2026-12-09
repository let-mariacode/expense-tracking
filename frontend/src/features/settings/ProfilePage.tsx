import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { User } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import { Label } from "@/components/ui/label.tsx";
import { meQueryKey, meQueryOptions } from "@/features/auth/queries.ts";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { analyticsQueryKey } from "@/features/analytics/queries.ts";
import { CurrencySelect } from "@/features/currencies/CurrencySelect.tsx";
import { DisplayCurrencySwitcher } from "@/features/currencies/display-currency.tsx";
import { errorMessageKey, fieldErrorKeys } from "@/lib/api-errors.ts";
import { LanguageSwitcher } from "@/i18n/LanguageSwitcher.tsx";
import { ThemeSwitcher } from "@/theme/ThemeSwitcher.tsx";

export function ProfilePage() {
  const api = useApi();
  const { t, i18n } = useTranslation();
  const me = useQuery(meQueryOptions(api));

  if (me.isPending) {
    return <output className="block text-sm text-muted-foreground">{t("profile.loading")}</output>;
  }

  if (me.isError) {
    return (
      <div className="grid gap-6">
        <Alert variant="destructive">
          <AlertDescription className="flex items-center gap-3">
            {t("profile.loadError")} {t(errorMessageKey(me.error))}
            <Button variant="outline" size="sm" onClick={() => void me.refetch()}>
              {t("common.retry")}
            </Button>
          </AlertDescription>
        </Alert>

        <PreferencesCard />
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <h1 className="text-xl font-semibold">{t("profile.title")}</h1>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("profile.account")}</h2>
          </CardTitle>
        </CardHeader>

        <CardContent>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-muted-foreground">{t("profile.email")}</dt>
            <dd>{me.data.email}</dd>

            <dt className="text-muted-foreground">{t("profile.memberSince")}</dt>
            <dd>{new Date(me.data.created_at).toLocaleDateString(i18n.language)}</dd>
          </dl>
        </CardContent>
      </Card>

      <BaseCurrencyForm user={me.data} />

      <TimeZoneForm user={me.data} />

      <PreferencesCard />
    </div>
  );
}

/** Language, theme and display currency, plus log out; they used to sit in the app header. */
function PreferencesCard() {
  const api = useApi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);

    await api.logout();
    queryClient.clear();

    await router.navigate({ to: "/login" });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("profile.preferences.title")}</h2>
        </CardTitle>
      </CardHeader>

      <CardContent className="grid gap-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <LanguageSwitcher />

          <ThemeSwitcher />

          <DisplayCurrencySwitcher />
        </div>

        <div>
          <Button variant="outline" onClick={() => void logout()} disabled={loggingOut}>
            {loggingOut ? t("nav.loggingOut") : t("nav.logout")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function BaseCurrencyForm({ user }: { user: User }) {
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
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("profile.baseCurrency.title")}</h2>
        </CardTitle>
        <CardDescription>{t("profile.baseCurrency.description")}</CardDescription>
      </CardHeader>

      <CardContent>
        <form className="grid max-w-sm gap-4" onSubmit={onSubmit}>
          <div className="grid gap-1.5">
            <Label htmlFor="profile-currency">{t("profile.baseCurrency.label")}</Label>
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

          {update.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{t(fieldError ?? errorMessageKey(update.error))}</AlertDescription>
            </Alert>
          ) : null}

          {update.isSuccess && unchanged ? (
            <output className="block text-sm text-muted-foreground">
              {t("profile.baseCurrency.updated", { currency: user.base_currency })}
            </output>
          ) : null}

          <div>
            <Button type="submit" disabled={unchanged || update.isPending}>
              {update.isPending ? t("common.saving") : t("common.save")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/** Zones some browsers still list under an outdated name, with the name to offer instead. */
const RENAMED_TIME_ZONES: Record<string, string> = { "Europe/Kiev": "Europe/Kyiv" };

/** IANA names the browser knows, with UTC, and the current value even if the browser does not list it. */
function timeZoneOptions(current: string): string[] {
  const known =
    typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];

  const offered = known.map((zone) => RENAMED_TIME_ZONES[zone] ?? zone);

  return [...new Set(["UTC", ...offered, current])].toSorted();
}

function TimeZoneForm({ user }: { user: User }) {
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
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("profile.timezone.title")}</h2>
        </CardTitle>
        <CardDescription>{t("profile.timezone.description")}</CardDescription>
      </CardHeader>

      <CardContent>
        <form className="grid max-w-sm gap-4" onSubmit={onSubmit}>
          <div className="grid gap-1.5">
            <Label htmlFor="profile-timezone">{t("profile.timezone.label")}</Label>

            <NativeSelect
              id="profile-timezone"
              className="w-full"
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
          </div>

          {update.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{t(fieldError ?? errorMessageKey(update.error))}</AlertDescription>
            </Alert>
          ) : null}

          {update.isSuccess && unchanged ? (
            <output className="block text-sm text-muted-foreground">
              {t("profile.timezone.updated", { timezone: user.timezone })}
            </output>
          ) : null}

          <div>
            <Button type="submit" disabled={unchanged || update.isPending}>
              {update.isPending ? t("common.saving") : t("common.save")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
