import type { ReactNode } from "react";
import { CircleAlert, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { Card } from "./card.tsx";

/** An error line under a field: icon plus text, so it never relies on colour alone. */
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
        "flex items-start gap-1.5 text-13 leading-normal text-danger-foreground",
        className,
      )}
    >
      <CircleAlert aria-hidden className="mt-px size-4 shrink-0" />

      <span>{children}</span>
    </p>
  );
}

/** A card-sized error: the same card with a danger icon box. */
export function ErrorCard({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Card role="alert" className="flex-row items-start gap-4 px-6">
      <span className="flex size-14 shrink-0 items-center justify-center rounded-18 bg-destructive/14 text-destructive">
        <TriangleAlert aria-hidden className="size-6.5" strokeWidth={2} />
      </span>

      <div className="grid gap-1">
        <h3 className="text-18 font-extrabold">{title}</h3>

        {children ? (
          <p className="text-14 leading-normal text-muted-foreground">{children}</p>
        ) : null}

        {actions ? <div className="mt-3 flex gap-2.5">{actions}</div> : null}
      </div>
    </Card>
  );
}
