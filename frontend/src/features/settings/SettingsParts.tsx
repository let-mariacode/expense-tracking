import { useState, type FormEvent, type ReactNode } from "react";

import { useTranslation } from "react-i18next";

import { useLayout } from "@/app/layouts/use-layout.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog.tsx";
import { ErrorLine } from "@/components/ui/error-state.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet.tsx";
import { AuthField } from "@/features/auth/AuthCard.tsx";
import type { TranslationKey } from "@/i18n/index.ts";
import { cn } from "@/lib/utils.ts";

export function SettingsSection(props: { title: string; children: ReactNode }) {
  const mobile = useLayout() === "mobile";

  return (
    <section
      className={cn(
        "border border-border bg-card",
        mobile ? "rounded-22 px-4.5 py-4" : "rounded-24 p-6",
      )}
    >
      <h2 className="mb-2 text-18 font-extrabold">{props.title}</h2>

      {props.children}
    </section>
  );
}

export function SettingRow(props: {
  title: string;
  description: ReactNode;
  children: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-sidebar-border py-3.5">
      <div className="grid min-w-50 flex-1 gap-0.75">
        <span className="text-15 font-bold">{props.title}</span>

        <span className="text-13 leading-snug text-muted-foreground">{props.description}</span>
      </div>

      {props.children}

      {props.note ? <div className="basis-full">{props.note}</div> : null}
    </div>
  );
}

export const ACTION_BUTTON = "h-10 rounded-14 px-4 text-14";

export interface FormField {
  name: string;
  label: string;
  type?: string;
  autoComplete?: string;
  initial?: string;
  hint?: string;
  placeholder?: string;
  maxLength?: number;
}

type Values = Record<string, string>;

export function FormDialog(props: {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  description: string;
  submitLabel: string;
  pendingLabel: string;
  tone?: "default" | "danger";
  fields: FormField[];
  pending: boolean;
  error?: TranslationKey | undefined;
  fieldErrors?: Record<string, TranslationKey | undefined>;
  validate?(values: Values): Record<string, TranslationKey>;
  canSubmit?(values: Values): boolean;
  onSubmit(values: Values): void;
}) {
  const mobile = useLayout() === "mobile";

  const form = props.open ? <DialogForm {...props} /> : null;

  if (mobile) {
    return (
      <Sheet open={props.open} onOpenChange={props.onOpenChange}>
        <SheetContent>
          <SheetTitle className="text-20">{props.title}</SheetTitle>

          <SheetDescription className="text-14 text-muted-foreground">
            {props.description}
          </SheetDescription>

          {form}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-w-130 gap-5" closeClassName="top-4 right-4 size-11 rounded-12">
        <DialogTitle className="pr-12 text-22 font-extrabold">{props.title}</DialogTitle>

        <DialogDescription>{props.description}</DialogDescription>

        {form}
      </DialogContent>
    </Dialog>
  );
}

function DialogForm(props: Parameters<typeof FormDialog>[0]) {
  const { t } = useTranslation();

  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(props.fields.map((field) => [field.name, field.initial ?? ""])),
  );

  const [localErrors, setLocalErrors] = useState<Record<string, TranslationKey>>({});

  const danger = props.tone === "danger";

  function change(name: string, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
    setLocalErrors(({ [name]: _cleared, ...rest }) => rest);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const found = props.validate?.(values) ?? {};

    setLocalErrors(found);

    if (Object.keys(found).length === 0) props.onSubmit(values);
  }

  const submitDisabled = props.pending || props.canSubmit?.(values) === false;

  return (
    <form className="grid gap-4" onSubmit={onSubmit} noValidate>
      {props.fields.map((field) => {
        const key = localErrors[field.name] ?? props.fieldErrors?.[field.name];

        return (
          <AuthField
            key={field.name}
            id={`settings-${field.name}`}
            label={field.label}
            type={field.type ?? "text"}
            autoComplete={field.autoComplete ?? "off"}
            value={values[field.name] ?? ""}
            onChange={(event) => change(field.name, event.target.value)}
            hint={field.hint}
            error={key ? t(key) : undefined}
            {...(field.placeholder ? { placeholder: field.placeholder } : {})}
            {...(field.maxLength ? { maxLength: field.maxLength } : {})}
          />
        );
      })}

      {props.error ? <ErrorLine>{t(props.error)}</ErrorLine> : null}

      <Button
        type="submit"
        size="lg"
        variant={danger ? "dangerSolid" : "default"}
        className="w-full"
        disabled={submitDisabled}
      >
        {props.pending ? props.pendingLabel : props.submitLabel}
      </Button>
    </form>
  );
}
