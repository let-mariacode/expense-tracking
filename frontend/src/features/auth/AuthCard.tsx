import { Link } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BrandRow } from "@/components/BrandRow.tsx";
import { ErrorLine } from "@/components/ui/error-state.tsx";
import { Input } from "@/components/ui/input.tsx";
import type { TranslationKey } from "@/i18n/index.ts";
import { LanguageSwitcher } from "@/i18n/LanguageSwitcher.tsx";
import { ThemeSwitcher } from "@/theme/ThemeSwitcher.tsx";

const LINK = "font-extrabold text-accent-text";

/**
 * Page frame of the login, registration and reset screens: a brand panel on
 * the left from 1024px, a single column below it with the logo row on top.
 */
export function AuthLayout(props: { children: ReactNode }) {
  const { t } = useTranslation();

  return (
    <div className="min-h-svh bg-background text-foreground lg:flex">
      {/* The panel is dark in both themes, so it carries its own theme scope. */}
      <section
        data-theme="dark"
        className="hidden shrink grow basis-105 flex-col justify-between gap-10 border-r border-border bg-gradient-promo p-12 text-foreground lg:flex"
      >
        <BrandRow />

        <div className="flex max-w-115 flex-col gap-5">
          <h2 className="text-40 leading-display font-extrabold tracking-display">
            {t("auth.promo.headline")}
          </h2>

          <ul className="flex flex-col gap-3.5 text-15 text-chip-foreground">
            <li>{t("auth.promo.point1")}</li>
            <li>{t("auth.promo.point2")}</li>
            <li>{t("auth.promo.point3")}</li>
          </ul>
        </div>

        <p className="text-13 text-muted-foreground">{t("auth.promo.footer")}</p>
      </section>

      <main className="flex shrink grow basis-105 justify-center px-6 pt-12 pb-6 lg:items-center lg:py-12">
        <div className="flex w-full max-w-100 flex-col gap-6 lg:gap-0">
          <div className="lg:hidden">
            <BrandRow />
          </div>

          <div className="flex flex-col gap-4.5">
            {props.children}

            <div className="mt-2 flex items-center justify-center gap-3">
              <LanguageSwitcher />

              <ThemeSwitcher />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

/** Title and subtitle on top of the form. */
export function AuthHeader(props: { title: string; description: string }) {
  return (
    <div className="grid gap-1.5">
      <h1 className="text-26 font-extrabold tracking-brand">{props.title}</h1>

      <p className="text-14 leading-normal text-muted-foreground">{props.description}</p>
    </div>
  );
}

/** "Already have an account? Log in" row under the form. */
export function AuthSwitch(props: { text: string; to: "/login" | "/register"; label: string }) {
  return (
    <p className="flex justify-center gap-1.5 text-14 text-muted-foreground">
      {props.text}

      <Link to={props.to} className={LINK}>
        {props.label}
      </Link>
    </p>
  );
}

/** Teal text link inside a form, such as "Forgot password?". */
export function AuthLink(props: { to: "/forgot-password"; children: ReactNode }) {
  return (
    <Link to={props.to} className="text-13 font-bold text-accent-text">
      {props.children}
    </Link>
  );
}

/** Label (with an optional link on its right), input, hint and error line. */
export function AuthField({
  id,
  label,
  aside,
  hint,
  error,
  ...input
}: Omit<ComponentProps<typeof Input>, "aria-invalid" | "aria-describedby"> & {
  id: string;
  label: string;
  aside?: ReactNode;
  hint?: string | undefined;
  error?: string | undefined;
}) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-13 font-semibold text-muted-foreground">
          {label}
        </label>

        {aside}
      </div>

      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : hint ? hintId : undefined}
        {...input}
      />

      {hint && !error ? (
        <p id={hintId} className="text-12 text-muted-soft">
          {hint}
        </p>
      ) : null}

      {error ? <ErrorLine id={errorId}>{error}</ErrorLine> : null}
    </div>
  );
}

/** A field's error, given as a translation key. */
export function FieldError(props: { id: string; messageKey: TranslationKey | undefined }) {
  const { t } = useTranslation();

  if (!props.messageKey) return null;

  return <ErrorLine id={props.id}>{t(props.messageKey)}</ErrorLine>;
}
