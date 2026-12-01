import type { ReactNode } from "react";
import { Label } from "@/components/ui/label.tsx";

/** A labelled form control with an optional hint. */
export function Field(props: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={props.id}>{props.label}</Label>

      {props.children}

      {props.hint ? <p className="text-xs text-muted-foreground">{props.hint}</p> : null}
    </div>
  );
}
