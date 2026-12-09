import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils.ts";
import { Slot } from "radix-ui";

/**
 * Button per the design mockup: 46px (default) and 50px (lg) heights.
 * `xs`, `sm` and `icon` sizes and the `outline`, `ghost`, `link` variants are
 * not in the mockup; they stay only because existing screens use them.
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 border border-transparent text-14 whitespace-nowrap transition-[filter,transform,background-color,border-color] outline-hidden select-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40 aria-busy:opacity-85 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-gradient-accent px-5 font-extrabold text-on-gradient hover:brightness-108 active:scale-98 active:brightness-92",
        secondary:
          "border-border-strong bg-hover-soft font-bold text-foreground hover:bg-hover-strong",
        destructive:
          "border-destructive/40 bg-destructive/8 font-bold text-danger-foreground hover:border-destructive hover:bg-destructive/16",
        dangerSolid:
          "bg-danger-solid font-extrabold text-danger-solid-foreground hover:brightness-108 active:scale-98 active:brightness-92",
        outline: "border-border bg-card font-semibold hover:bg-hover-soft",
        ghost: "font-semibold hover:bg-hover-soft",
        link: "font-semibold text-accent-text underline-offset-4 hover:underline",
      },
      size: {
        default: "h-11.5 rounded-12 px-5",
        lg: "h-12.5 rounded-14 px-5 text-15",
        sm: "h-9 rounded-10 px-3 text-13",
        xs: "h-7 rounded-9 px-2 text-12",
        icon: "size-11.5 rounded-12",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  loading = false,
  children,
  disabled,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    /** Shows a ⟳ before the label and ignores clicks. */
    loading?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {loading ? <span aria-hidden>⟳</span> : null}

          {children}
        </>
      )}
    </Comp>
  );
}

export { Button, buttonVariants };
