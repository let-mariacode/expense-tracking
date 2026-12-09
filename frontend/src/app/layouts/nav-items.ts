import type { ComponentType } from "react";
import type { TranslationKey } from "@/i18n/index.ts";
import {
  AnalyticsIcon,
  CategoriesIcon,
  HomeIcon,
  ImportIcon,
  MonobankIcon,
  TransactionsIcon,
  WalletsIcon,
} from "./nav-icons.tsx";

export interface NavItem {
  to: "/" | "/wallets" | "/transactions" | "/analytics" | "/imports" | "/monobank" | "/categories";
  label: TranslationKey;
  icon: ComponentType<{ className?: string }>;
}

/**
 * The sidebar and rail items, in the mockup's order. Home is "/", which still
 * redirects to the transactions page until a home screen exists.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/", label: "nav.home", icon: HomeIcon },
  { to: "/wallets", label: "nav.wallets", icon: WalletsIcon },
  { to: "/transactions", label: "nav.transactions", icon: TransactionsIcon },
  { to: "/analytics", label: "nav.analytics", icon: AnalyticsIcon },
  { to: "/imports", label: "nav.imports", icon: ImportIcon },
  { to: "/monobank", label: "nav.monobank", icon: MonobankIcon },
  { to: "/categories", label: "nav.categories", icon: CategoriesIcon },
];
