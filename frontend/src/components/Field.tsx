import type { ReactNode } from "react";

import { Label } from "@/components/ui/label.tsx";
import { cn } from "@/lib/utils.ts";

export function Field(props: {
  id: string;
  label: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("grid content-start gap-1.5", props.className)}>
      <Label htmlFor={props.id}>{props.label}</Label>

      {props.children}

      {props.hint ? <p className="text-xs text-muted-foreground">{props.hint}</p> : null}
    </div>
  );
}
