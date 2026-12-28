import { useTranslation } from "react-i18next";

import { Segmented } from "@/components/ui/segmented.tsx";
import { CurrencySelect } from "@/features/currencies/CurrencySelect.tsx";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { activeLanguage, LANGUAGES } from "@/i18n/index.ts";
import { applyTheme, THEME_PREFERENCES } from "@/theme/theme.ts";
import { useThemePreference } from "@/theme/useTheme.ts";

import { SettingRow, SettingsSection } from "./SettingsParts.tsx";
import { SEGMENT_ITEM, SEGMENT } from "./shared.tsx";

const MAIN_CURRENCIES = [
  { value: "UAH", label: "₴ UAH" },
  { value: "USD", label: "$ USD" },
  { value: "EUR", label: "€ EUR" },
] as const;

export function AppearanceSection() {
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
