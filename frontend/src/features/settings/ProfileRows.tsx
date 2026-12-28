import { useState, type FormEvent } from "react";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type { User } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { Segmented } from "@/components/ui/segmented.tsx";
import { analyticsQueryKey } from "@/features/analytics/queries.ts";
import { meQueryKey } from "@/features/auth/queries.ts";
import { CurrencySelect } from "@/features/currencies/CurrencySelect.tsx";
import { errorMessageKey, fieldErrorKeys } from "@/lib/api-errors.ts";

import { ACTION_BUTTON, SettingRow } from "./SettingsParts.tsx";
import { SEGMENT_ITEM, SEGMENT } from "./shared.tsx";
import { timeZoneOptions } from "./time-zones.ts";

export function BaseCurrencyRow({ user }: { user: User }) {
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

export function TimeZoneRow({ user }: { user: User }) {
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

export function AiSuggestionsRow({ user }: { user: User }) {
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
