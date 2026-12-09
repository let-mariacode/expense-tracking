import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import type { TranslationKey } from "@/i18n/index.ts";
import { LanguageSwitcher } from "@/i18n/LanguageSwitcher.tsx";
import { ThemeSwitcher } from "@/theme/ThemeSwitcher.tsx";

/** Centered card used by the login and registration pages. */
export function AuthCard(props: { title: string; description: string; children: ReactNode }) {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 bg-background p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1>{props.title}</h1>
          </CardTitle>
          <CardDescription>{props.description}</CardDescription>
        </CardHeader>

        <CardContent>{props.children}</CardContent>
      </Card>

      <div className="flex items-center gap-3">
        <LanguageSwitcher />

        <ThemeSwitcher />
      </div>
    </main>
  );
}

/** A field's error, given as a translation key. */
export function FieldError(props: { id: string; messageKey: TranslationKey | undefined }) {
  const { t } = useTranslation();

  if (!props.messageKey) return null;

  return (
    <p id={props.id} className="text-xs text-destructive">
      {t(props.messageKey)}
    </p>
  );
}
