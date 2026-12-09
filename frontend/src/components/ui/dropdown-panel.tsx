import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { cn } from "@/lib/utils.ts";

export interface DropdownOption {
  value: string;
  label: string;
  /** Muted value on the right, for example a count. */
  hint?: string;
}

/** Multi-select: a trigger button and a panel of checkbox items that stays open while choosing. */
export function MultiSelectDropdown(props: {
  label: string;
  options: readonly DropdownOption[];
  values: readonly string[];
  onValuesChange(values: string[]): void;
  disabled?: boolean;
  /** A leading item that clears the choice, for example "All wallets". */
  allLabel?: string;
}) {
  const { options, values } = props;

  function toggle(value: string, checked: boolean) {
    props.onValuesChange(checked ? [...values, value] : values.filter((item) => item !== value));
  }

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        disabled={props.disabled}
        className={cn(
          "group inline-flex h-11 items-center gap-2 rounded-12 border border-border bg-card px-4 text-14 font-semibold text-chip-foreground transition-colors outline-hidden hover:border-border-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40",
          "data-[state=open]:border-thick data-[state=open]:border-primary data-[state=open]:text-selected-foreground",
          values.length > 0 && "border-thick border-primary text-selected-foreground",
        )}
      >
        {props.label}

        <ChevronDown aria-hidden className="size-4" />
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={8}
          className="z-50 w-60 max-w-70 min-w-60 rounded-18 border border-border-strong bg-card p-2 text-card-foreground shadow-panel outline-hidden"
        >
          {props.allLabel ? (
            <DropdownMenu.CheckboxItem
              checked={values.length === 0}
              onCheckedChange={() => props.onValuesChange([])}
              onSelect={(event) => event.preventDefault()}
              className="group/item flex cursor-pointer items-center gap-3 rounded-10 px-3 py-2.5 text-14 outline-hidden focus-visible:bg-row-hover data-highlighted:bg-row-hover data-[state=checked]:bg-row-selected data-[state=checked]:font-bold"
            >
              <span
                aria-hidden
                className="flex size-4.5 shrink-0 items-center justify-center rounded-5 border-thick border-border-hover group-data-[state=checked]/item:border-primary group-data-[state=checked]/item:bg-primary"
              >
                <DropdownMenu.ItemIndicator>
                  <Check className="size-3 text-primary-foreground" strokeWidth={3} />
                </DropdownMenu.ItemIndicator>
              </span>

              <span className="flex-1">{props.allLabel}</span>
            </DropdownMenu.CheckboxItem>
          ) : null}

          {options.map((option) => (
            <DropdownMenu.CheckboxItem
              key={option.value}
              checked={values.includes(option.value)}
              onCheckedChange={(checked) => toggle(option.value, checked === true)}
              // Keep the panel open so several items can be chosen.
              onSelect={(event) => event.preventDefault()}
              className="group/item flex cursor-pointer items-center gap-3 rounded-10 px-3 py-2.5 text-14 outline-hidden focus-visible:bg-row-hover data-highlighted:bg-row-hover data-[state=checked]:bg-row-selected data-[state=checked]:font-bold"
            >
              <span
                aria-hidden
                className="flex size-4.5 shrink-0 items-center justify-center rounded-5 border-thick border-border-hover group-data-[state=checked]/item:border-primary group-data-[state=checked]/item:bg-primary"
              >
                <DropdownMenu.ItemIndicator>
                  <Check className="size-3 text-primary-foreground" strokeWidth={3} />
                </DropdownMenu.ItemIndicator>
              </span>

              <span className="flex-1">{option.label}</span>

              {option.hint ? <span className="text-12 text-muted-soft">{option.hint}</span> : null}
            </DropdownMenu.CheckboxItem>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
