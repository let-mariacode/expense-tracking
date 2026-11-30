import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button.tsx";
import { activeLanguage, LANGUAGES } from "./index.ts";

/** Two buttons, one per language, each labelled in its own language. */
export function LanguageSwitcher() {
  const { t, i18n } = useTranslation();
  const current = activeLanguage(i18n);

  return (
    <fieldset className="flex items-center gap-1">
      <legend className="sr-only">{t("language.label")}</legend>

      {LANGUAGES.map((language) => (
        <Button
          key={language}
          type="button"
          size="xs"
          variant={language === current ? "secondary" : "ghost"}
          aria-pressed={language === current}
          lang={language}
          onClick={() => void i18n.changeLanguage(language)}
        >
          {t(`language.${language}`)}
        </Button>
      ))}
    </fieldset>
  );
}
