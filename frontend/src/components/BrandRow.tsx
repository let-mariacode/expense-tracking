import { useTranslation } from "react-i18next";
import { LogoMark } from "@/app/layouts/nav-icons.tsx";

/** Logo box and the app name; the row on top of the auth and onboarding screens. */
export function BrandRow() {
  const { t } = useTranslation();

  return (
    <div className="flex items-center gap-2.5">
      <span
        aria-hidden
        className="flex size-9.5 shrink-0 items-center justify-center rounded-12 bg-gradient-accent text-on-gradient"
      >
        <LogoMark className="size-5" strokeWidth={2.6} />
      </span>

      <span className="text-22 font-extrabold tracking-brand">{t("shell.brand")}</span>
    </div>
  );
}
