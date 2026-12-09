import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button.tsx";
import { applyTheme, THEMES } from "./theme.ts";
import { useTheme } from "./useTheme.ts";

/** One button per theme, like the language switcher. */
export function ThemeSwitcher() {
  const { t } = useTranslation();
  const current = useTheme();

  return (
    <fieldset className="flex items-center gap-1">
      <legend className="sr-only">{t("theme.label")}</legend>

      {THEMES.map((theme) => (
        <Button
          key={theme}
          type="button"
          size="xs"
          variant={theme === current ? "secondary" : "ghost"}
          aria-pressed={theme === current}
          onClick={() => applyTheme(theme)}
        >
          {t(`theme.${theme}`)}
        </Button>
      ))}
    </fieldset>
  );
}
