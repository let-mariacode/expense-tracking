import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils.ts";

const TONES = {
  teal: "bg-accent-from/13 text-accent-icon",
  indigo: "bg-accent-to/13 text-indigo",
} as const;

/** Nothing to show yet: an icon box, a title, a line of text and up to two actions. */
export function EmptyState(props: {
  icon: LucideIcon;
  tone: keyof typeof TONES;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  const Icon = props.icon;

  return (
    <section className="grid justify-items-start gap-3.5 rounded-22 border border-border bg-card p-6">
      <span
        className={cn("flex size-14 items-center justify-center rounded-18", TONES[props.tone])}
      >
        <Icon aria-hidden className="size-6.5" strokeWidth={2} />
      </span>

      <div className="grid gap-1.5">
        <h2 className="text-18 font-extrabold">{props.title}</h2>

        {props.children ? (
          <p className="text-14 leading-normal text-muted-foreground">{props.children}</p>
        ) : null}
      </div>

      {props.actions ? <div className="flex flex-wrap gap-2.5">{props.actions}</div> : null}
    </section>
  );
}
