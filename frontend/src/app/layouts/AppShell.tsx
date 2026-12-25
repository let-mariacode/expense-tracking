import type { ReactNode } from "react";

import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import {
  NotificationBell,
  NotificationBellLink,
} from "@/features/notifications/NotificationBell.tsx";
import { useTransactionDialog } from "@/features/transactions/TransactionDialog.tsx";
import { activeLanguage } from "@/i18n/index.ts";
import { cn } from "@/lib/utils.ts";
import { useTheme } from "@/theme/useTheme.ts";

import {
  LogoMark,
  HomeIcon,
  PlusIcon,
  SettingsIcon,
  TransactionsIcon,
  AnalyticsIcon,
} from "./nav-icons.tsx";
import { NAV_ITEMS } from "./nav-items.ts";
import type { ShellLayout } from "./use-layout.ts";

export interface ShellUser {
  name: string;
}

export interface AppShellProps {
  layout: ShellLayout;
  user: ShellUser | undefined;
  children: ReactNode;
  className?: string;
  /** False once the server has said it is not set up for Monobank. */
  monobank?: boolean | undefined;
}

const useNavItems = (monobank: boolean) =>
  monobank ? NAV_ITEMS : NAV_ITEMS.filter((item) => item.to !== "/monobank");

const FOCUS =
  "outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring";

function initial(user: ShellUser | undefined): string {
  return (user?.name.charAt(0) ?? "").toUpperCase();
}

function Avatar(props: { user: ShellUser | undefined; className: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-segment-active text-14 font-bold",
        props.className,
      )}
    >
      {initial(props.user)}
    </span>
  );
}

function Logo(props: { box: string; icon: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center bg-gradient-accent text-on-gradient",
        props.box,
      )}
    >
      <LogoMark className={props.icon} strokeWidth={2.6} />
    </span>
  );
}

function Sidebar({ user, monobank }: { user: ShellUser | undefined; monobank: boolean }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const items = useNavItems(monobank);

  const language = activeLanguage(i18n) === "uk" ? "UA" : "EN";

  return (
    <nav
      aria-label={t("nav.main")}
      className="sticky top-0 flex h-svh max-w-65 min-w-55 shrink grow basis-60 flex-col self-start overflow-y-auto gap-7 border-r border-sidebar-border bg-sidebar px-5 py-7"
    >
      <div className="flex items-center gap-2.5 px-2">
        <Logo box="size-8.5 rounded-11" icon="size-4.5" />

        <span className="text-20 font-extrabold tracking-brand">{t("shell.brand")}</span>

        <span className="ml-auto">
          <NotificationBell />
        </span>
      </div>

      <div className="flex flex-col gap-1">
        {items.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className={cn(
              "group flex items-center gap-3 rounded-12 px-3 py-2.75 text-14 font-semibold text-muted-foreground data-[status=active]:bg-row-selected data-[status=active]:font-bold data-[status=active]:text-selected-foreground",
              FOCUS,
            )}
          >
            <item.icon className="size-4.75 group-data-[status=active]:text-accent-icon" />

            {t(item.label)}
          </Link>
        ))}
      </div>

      <Link
        to="/profile"
        className={cn("mt-auto flex items-center gap-2.5 rounded-14 bg-card-alt p-2.5", FOCUS)}
      >
        <span className="sr-only">{t("shell.profileCard")}</span>

        <Avatar user={user} className="size-9" />

        <span className="grid min-w-0">
          <span className="truncate text-13 font-bold">{user?.name}</span>

          <span className="text-12 text-muted-foreground">
            {language} · {t(theme === "light" ? "shell.themeLight" : "shell.themeDark")}
          </span>
        </span>
      </Link>
    </nav>
  );
}

function Rail({ user, monobank }: { user: ShellUser | undefined; monobank: boolean }) {
  const { t } = useTranslation();
  const items = useNavItems(monobank);

  return (
    <nav
      aria-label={t("nav.main")}
      className="sticky top-0 flex h-svh w-19 flex-none flex-col items-center gap-2 self-start overflow-y-auto border-r border-sidebar-border bg-sidebar px-3.5 py-5"
    >
      <Logo box="mb-4 size-10 rounded-12" icon="size-5" />

      {items.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          aria-label={t(item.label)}
          className={cn(
            "group flex size-12 items-center justify-center rounded-14 text-muted-foreground data-[status=active]:bg-row-selected",
            FOCUS,
          )}
        >
          <item.icon className="size-5.5 group-data-[status=active]:text-accent-icon" />
        </Link>
      ))}

      <div className="mt-auto">
        <NotificationBell />
      </div>

      <Link to="/profile" aria-label={t("nav.profile")} className={cn("rounded-full", FOCUS)}>
        <Avatar user={user} className="size-10" />
      </Link>
    </nav>
  );
}

const TAB =
  "group flex min-w-15 flex-col items-center gap-1 text-11 font-semibold text-muted-soft data-[status=active]:font-bold data-[status=active]:text-accent-text";

function BottomNav() {
  const { t } = useTranslation();
  const { openAdd } = useTransactionDialog();

  return (
    <nav
      aria-label={t("nav.main")}
      className="fixed inset-x-0 bottom-0 z-40 flex h-19.5 items-center justify-around border-t border-sidebar-border bg-sidebar px-3 pt-2 pb-3.5"
    >
      <Link to="/" className={cn(TAB, FOCUS)}>
        <HomeIcon className="size-5.5 group-data-[status=active]:text-accent-icon" />
        {t("nav.home")}
      </Link>

      <Link to="/transactions" className={cn(TAB, FOCUS)}>
        <TransactionsIcon className="size-5.5 group-data-[status=active]:text-accent-icon" />
        {t("nav.operations")}
      </Link>

      <button
        type="button"
        onClick={openAdd}
        aria-label={t("shell.addTransaction")}
        className={cn(
          "-mt-4.5 flex size-13 items-center justify-center rounded-full bg-gradient-accent text-on-gradient",
          FOCUS,
        )}
      >
        <PlusIcon className="size-6" strokeWidth={2.6} />
      </button>

      <Link to="/analytics" className={cn(TAB, FOCUS)}>
        <AnalyticsIcon className="size-5.5 group-data-[status=active]:text-accent-icon" />
        {t("nav.analytics")}
      </Link>

      <Link to="/profile" className={cn(TAB, FOCUS)}>
        <SettingsIcon className="size-5.5 group-data-[status=active]:text-accent-icon" />
        {t("nav.more")}
      </Link>
    </nav>
  );
}

function MobileHeader({ user }: { user: ShellUser | undefined }) {
  const { t } = useTranslation();

  return (
    <header className="flex items-center justify-between px-5 pt-5">
      <div className="flex items-center gap-3">
        <Avatar user={user} className="size-10" />

        <div className="grid">
          <span className="text-12 text-muted-foreground">{t("shell.greeting")}</span>

          <span className="text-16 font-extrabold">{user?.name}</span>
        </div>
      </div>

      <NotificationBellLink />
    </header>
  );
}

export function AppShell(props: AppShellProps) {
  if (props.layout === "mobile") {
    return (
      <div className={cn("min-h-svh bg-background pb-24 text-foreground", props.className)}>
        <MobileHeader user={props.user} />

        <main className="px-5 pt-4">{props.children}</main>

        <BottomNav />
      </div>
    );
  }

  return (
    <div className={cn("flex min-h-svh bg-background text-foreground", props.className)}>
      {props.layout === "desktop" ? (
        <Sidebar user={props.user} monobank={props.monobank ?? true} />
      ) : (
        <Rail user={props.user} monobank={props.monobank ?? true} />
      )}

      <main className="min-w-0 flex-1 px-10 py-8">{props.children}</main>
    </div>
  );
}
