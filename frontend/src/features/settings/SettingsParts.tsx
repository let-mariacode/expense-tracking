import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/Field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet.tsx";
import { useLayout } from "@/app/layouts/use-layout.ts";
import { cn } from "@/lib/utils.ts";

/** A card with a heading; its rows are SettingRow. */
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

/** Name and description on the left, the control on the right; wraps on narrow screens. */
export function SettingRow(props: {
  title: string;
  description: ReactNode;
  children: ReactNode;
  /** Shown under the row, for a message about the control. */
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

/**
 * The server has no endpoint for these yet, so confirming does nothing and says so.
 * `fields` are the inputs of the form (if any); nothing typed is sent anywhere.
 */
export function SoonDialog(props: {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  description: string;
  confirmLabel: string;
  fields?: { id: string; label: string; type?: string; autoComplete?: string }[];
}) {
  const { t } = useTranslation();
  const mobile = useLayout() === "mobile";

  const [shown, setShown] = useState(false);

  function onOpenChange(open: boolean) {
    if (!open) setShown(false);

    props.onOpenChange(open);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShown(true);
  }

  const form = (
    <form className="grid gap-4" onSubmit={onSubmit}>
      {(props.fields ?? []).map((field) => (
        <Field key={field.id} id={field.id} label={field.label}>
          <Input
            id={field.id}
            className="h-11.5"
            type={field.type ?? "text"}
            autoComplete={field.autoComplete ?? "off"}
          />
        </Field>
      ))}

      {shown ? (
        <output className="text-13 leading-normal text-muted-foreground">
          {t("settings.soon")}
        </output>
      ) : null}

      <Button type="submit" size="lg" className="w-full">
        {props.confirmLabel}
      </Button>
    </form>
  );

  if (mobile) {
    return (
      <Sheet open={props.open} onOpenChange={onOpenChange}>
        <SheetContent>
          <SheetTitle className="text-20">{props.title}</SheetTitle>

          <SheetDescription className="text-14 text-muted-foreground">
            {props.description}
          </SheetDescription>

          {props.open ? form : null}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={props.open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-130 gap-5" closeClassName="top-4 right-4 size-11 rounded-12">
        <DialogTitle className="pr-12 text-22 font-extrabold">{props.title}</DialogTitle>

        <DialogDescription>{props.description}</DialogDescription>

        {props.open ? form : null}
      </DialogContent>
    </Dialog>
  );
}
