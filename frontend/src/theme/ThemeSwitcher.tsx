import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button.tsx";
import { applyTheme, readStoredTheme, THEMES, type Theme } from "./theme.ts";

/** One button per theme, like the language switcher. */
export function ThemeSwitcher() {
  const { t } = useTranslation();
  const [current, setCurrent] = useState<Theme>(readStoredTheme);

  function choose(theme: Theme) {
    applyTheme(theme);
    setCurrent(theme);
  }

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
          onClick={() => choose(theme)}
        >
          {t(`theme.${theme}`)}
        </Button>
      ))}
    </fieldset>
  );
}
