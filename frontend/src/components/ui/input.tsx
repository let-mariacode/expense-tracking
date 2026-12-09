import * as React from "react";
import { cn } from "@/lib/utils.ts";
import { ErrorLine } from "./error-state.tsx";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-12 w-full min-w-0 rounded-12 border border-border bg-field px-3.5 text-15 font-semibold text-foreground transition-[border-color,box-shadow] outline-hidden file:inline-flex file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:font-medium placeholder:text-muted-foreground hover:border-border-hover focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-accent-from/20 disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/15",
        className,
      )}
      {...props}
    />
  );
}

/** Label above the field (6px gap), the field, and an error line under it. */
function TextField({
  label,
  error,
  id,
  ...props
}: Omit<React.ComponentProps<"input">, "aria-invalid"> & {
  label: string;
  error?: string | undefined;
}) {
  const generated = React.useId();
  const fieldId = id ?? generated;
  const errorId = `${fieldId}-error`;

  return (
    <div className="grid gap-1.5">
      <label htmlFor={fieldId} className="text-13 font-semibold text-muted-foreground">
        {label}
      </label>

      <Input
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...props}
      />

      {error ? <ErrorLine id={errorId}>{error}</ErrorLine> : null}
    </div>
  );
}

export { Input, TextField };
