import { ToggleGroup } from "radix-ui";
import { cn } from "@/lib/utils.ts";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

/** Exactly one option is always active. */
export function Segmented<T extends string>(props: {
  value: T;
  onValueChange(value: T): void;
  options: readonly SegmentedOption<T>[];
  "aria-label": string;
  className?: string;
  /** Classes of each item, to override its size. */
  itemClassName?: string;
}) {
  return (
    <ToggleGroup.Root
      type="single"
      value={props.value}
      aria-label={props["aria-label"]}
      onValueChange={(next) => {
        // Radix reports "" when the active item is pressed again; keep the choice.
        if (next) props.onValueChange(next as T);
      }}
      className={cn("flex gap-1 rounded-12 border border-border bg-field p-1", props.className)}
    >
      {props.options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          className={cn(
            "h-10 flex-1 rounded-9 text-14 font-semibold text-muted-foreground transition-colors outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring data-[state=on]:bg-segment-active data-[state=on]:font-bold data-[state=on]:text-selected-foreground",
            props.itemClassName,
          )}
        >
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
