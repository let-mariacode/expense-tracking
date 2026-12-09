import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils.ts";
import { activeLanguage } from "@/i18n/index.ts";
import { useTheme } from "@/theme/useTheme.ts";
import {
  BellIcon,
  LogoMark,
  PlusIcon,
  SettingsIcon,
  HomeIcon,
  TransactionsIcon,
  AnalyticsIcon,
} from "./nav-icons.tsx";
import { NAV_ITEMS } from "./nav-items.ts";
import { ShellToolbar } from "./ShellToolbar.tsx";
import type { ShellLayout } from "./use-layout.ts";

export interface ShellUser {
  /** Shown in the profile card; the API has no display name, so this is the email's local part. */
  name: string;
}

export interface AppShellProps {
  layout: ShellLayout;
  user: ShellUser | undefined;
  onLogout(): void;
  loggingOut: boolean;
  children: ReactNode;
  className?: string;
}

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

/** Desktop: a labelled sidebar with the profile card pinned to the bottom. */
function Sidebar({ user }: { user: ShellUser | undefined }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const language = activeLanguage(i18n) === "uk" ? "UA" : "EN";

  return (
    <nav
      aria-label={t("nav.main")}
      className="flex max-w-65 min-w-55 shrink grow basis-60 flex-col gap-7 border-r border-sidebar-border bg-sidebar px-5 py-7"
    >
      <div className="flex items-center gap-2.5 px-2">
        <Logo box="size-8.5 rounded-11" icon="size-4.5" />

        <span className="text-20 font-extrabold tracking-brand">{t("shell.brand")}</span>
      </div>

      <div className="flex flex-col gap-1">
        {NAV_ITEMS.map((item) => (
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
        aria-label={t("shell.profileCard")}
        className={cn("mt-auto flex items-center gap-2.5 rounded-14 bg-card-alt p-2.5", FOCUS)}
      >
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

/** Tablet: an icon-only rail; the avatar at the bottom opens the profile. */
function Rail({ user }: { user: ShellUser | undefined }) {
  const { t } = useTranslation();

  return (
    <nav
      aria-label={t("nav.main")}
      className="flex w-19 flex-none flex-col items-center gap-2 border-r border-sidebar-border bg-sidebar px-3.5 py-5"
    >
      <Logo box="mb-4 size-10 rounded-12" icon="size-5" />

      {NAV_ITEMS.map((item) => (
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

      <Link
        to="/profile"
        aria-label={t("nav.profile")}
        className={cn("mt-auto rounded-full", FOCUS)}
      >
        <Avatar user={user} className="size-10" />
      </Link>
    </nav>
  );
}

const TAB =
  "group flex min-w-15 flex-col items-center gap-1 text-11 font-semibold text-muted-soft data-[status=active]:font-bold data-[status=active]:text-accent-text";

/** Mobile: the bottom bar with a centre action button. */
function BottomNav() {
  const { t } = useTranslation();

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

      <Link
        to="/transactions"
        aria-label={t("shell.addTransaction")}
        className={cn(
          "-mt-4.5 flex size-13 items-center justify-center rounded-full bg-gradient-accent text-on-gradient",
          FOCUS,
        )}
      >
        <PlusIcon className="size-6" strokeWidth={2.6} />
      </Link>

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

      {/* Not wired yet: notifications arrive in a later phase. */}
      <button
        type="button"
        aria-label={t("shell.notifications")}
        className={cn(
          "flex size-11 items-center justify-center rounded-full border border-border bg-card",
          FOCUS,
        )}
      >
        <BellIcon className="size-5" />
      </button>
    </header>
  );
}

/**
 * The app shell in its three layouts: sidebar (desktop), icon rail (tablet) and
 * bottom bar with a header (mobile). Pages render inside as `children`.
 */
export function AppShell(props: AppShellProps) {
  const toolbar = <ShellToolbar onLogout={props.onLogout} loggingOut={props.loggingOut} />;

  if (props.layout === "mobile") {
    return (
      <div className={cn("min-h-svh bg-background pb-24 text-foreground", props.className)}>
        <MobileHeader user={props.user} />

        <main className="px-5 pt-4">
          {toolbar}

          {props.children}
        </main>

        <BottomNav />
      </div>
    );
  }

  return (
    <div className={cn("flex min-h-svh bg-background text-foreground", props.className)}>
      {props.layout === "desktop" ? <Sidebar user={props.user} /> : <Rail user={props.user} />}

      <main className="min-w-0 flex-1 px-10 py-8">
        <div className="mx-auto max-w-4xl">
          {toolbar}

          {props.children}
        </div>
      </main>
    </div>
  );
}
