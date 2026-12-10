import * as React from "react";
import { Drawer } from "vaul";
import { cn } from "@/lib/utils.ts";
import { useReturnFocus } from "./return-focus.ts";

const Sheet = Drawer.Root;
const SheetTrigger = Drawer.Trigger;
const SheetClose = Drawer.Close;

/** Bottom sheet for mobile (vaul): drag handle, 28 top radius, 16 gap between blocks. */
function SheetContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof Drawer.Content>) {
  const returnFocus = useReturnFocus();

  return (
    <Drawer.Portal>
      <Drawer.Overlay className="fixed inset-0 z-50 bg-overlay" />

      <Drawer.Content
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 grid max-h-11/12 gap-4 overflow-y-auto rounded-t-28 border-t border-border bg-card px-5 pt-3 pb-6 text-card-foreground outline-hidden",
          className,
        )}
        {...returnFocus}
        {...props}
      >
        {/* Not Drawer.Handle: vaul injects its own handle size and colour. The whole sheet drags. */}
        <div aria-hidden className="mx-auto h-1.25 w-11 rounded-pill bg-border-strong" />

        {children}
      </Drawer.Content>
    </Drawer.Portal>
  );
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof Drawer.Title>) {
  return <Drawer.Title className={cn("text-22 font-extrabold", className)} {...props} />;
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof Drawer.Description>) {
  return (
    <Drawer.Description
      className={cn("text-14 leading-normal text-muted-foreground", className)}
      {...props}
    />
  );
}

export { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger };
