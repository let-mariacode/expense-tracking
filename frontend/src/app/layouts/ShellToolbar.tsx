import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button.tsx";
import { DisplayCurrencySwitcher } from "@/features/currencies/display-currency.tsx";
import { LanguageSwitcher } from "@/i18n/LanguageSwitcher.tsx";
import { ThemeSwitcher } from "@/theme/ThemeSwitcher.tsx";

/**
 * The controls the old header carried and the mockup shell has no place for:
 * display currency, language, theme and log out. A plain row at the top of the
 * content so they stay reachable on every layout.
 */
export function ShellToolbar(props: { onLogout(): void; loggingOut: boolean }) {
  const { t } = useTranslation();

  return (
    <div className="mb-4 flex flex-wrap items-center justify-end gap-x-4 gap-y-2 text-sm">
      <DisplayCurrencySwitcher />

      <LanguageSwitcher />

      <ThemeSwitcher />

      <Button variant="outline" size="sm" onClick={props.onLogout} disabled={props.loggingOut}>
        {props.loggingOut ? t("nav.loggingOut") : t("nav.logout")}
      </Button>
    </div>
  );
}
