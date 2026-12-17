import type { ReactNode } from "react";

import { CircleAlert, TriangleAlert } from "lucide-react";

import { cn } from "@/lib/utils.ts";

export function ErrorLine({
  id,
  className,
  children,
}: {
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <p
      id={id}
      role="alert"
      className={cn(
        "flex items-start gap-2 text-13 leading-normal text-danger-foreground",
        className,
      )}
    >
      <CircleAlert aria-hidden className="mt-px size-4 shrink-0" />

      <span>{children}</span>
    </p>
  );
}

const CARD_TONES = {
  warning: "bg-warning/13 text-warning",
  danger: "bg-destructive/14 text-destructive",
} as const;

export function ErrorCard({
  title,
  children,
  actions,
  tone = "warning",
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  tone?: keyof typeof CARD_TONES;
}) {
  return (
    <section
      role="alert"
      className="grid justify-items-start gap-3.5 rounded-22 border border-border bg-card p-6"
    >
      <span className={cn("flex size-14 items-center justify-center rounded-18", CARD_TONES[tone])}>
        <TriangleAlert aria-hidden className="size-6.5" strokeWidth={2} />
      </span>

      <div className="grid gap-1.5">
        <h2 className="text-18 font-extrabold">{title}</h2>

        {children ? (
          <p className="text-14 leading-normal text-muted-foreground">{children}</p>
        ) : null}
      </div>

      {actions ? <div className="flex flex-wrap gap-2.5">{actions}</div> : null}
    </section>
  );
}

export function ErrorBlock({
  title,
  children,
  actions,
}: {
  title?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="grid gap-3 rounded-16 border border-destructive/35 bg-destructive/8 p-4"
    >
      {title ? <h3 className="text-15 font-extrabold">{title}</h3> : null}

      <p className="text-13 leading-normal text-chip-foreground">{children}</p>

      {actions ? <div className="flex flex-wrap gap-2.5">{actions}</div> : null}
    </div>
  );
}

export function WarningNote({ children }: { children: ReactNode }) {
  return (
    <output className="flex items-start gap-2.5 rounded-14 border border-warning/35 bg-warning/10 px-3.5 py-3 text-13 leading-normal text-chip-foreground">
      <span aria-hidden className="font-extrabold text-warning">
        !
      </span>

      <span>{children}</span>
    </output>
  );
}
