import * as React from "react";
import { cn } from "@/lib/utils.ts";

/** A row in a list; a button, so it is focusable. `selected` marks the current one. */
function ListRow({
  className,
  selected = false,
  type = "button",
  ...props
}: React.ComponentProps<"button"> & { selected?: boolean }) {
  return (
    <button
      type={type}
      data-slot="list-row"
      aria-current={selected || undefined}
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded-14 p-3 text-left text-14 font-bold transition-colors outline-hidden hover:bg-row-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring",
        selected && "bg-row-selected",
        className,
      )}
      {...props}
    />
  );
}

export { ListRow };
