import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { NAV_ITEMS } from "@/app/layouts/nav-items.ts";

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
