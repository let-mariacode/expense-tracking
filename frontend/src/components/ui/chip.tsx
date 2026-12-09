import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils.ts";

const chipVariants = cva(
  "inline-flex shrink-0 items-center gap-1 rounded-pill px-3.5 py-2.25 text-13 font-bold whitespace-nowrap transition-colors outline-hidden select-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40",
  {
    variants: {
      variant: {
        default:
          "border border-border text-chip-foreground hover:border-border-hover hover:bg-hover-soft hover:text-foreground",
        selected: "border-thick border-primary bg-accent-from/10 text-selected-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

/** A pill used as a filter or tag. A button, so it is focusable and can be disabled. */
function Chip({
  className,
  variant,
  type = "button",
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof chipVariants>) {
  return (
    <button
      type={type}
      data-slot="chip"
      aria-pressed={variant === "selected" ? true : undefined}
      className={cn(chipVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Chip, chipVariants };
