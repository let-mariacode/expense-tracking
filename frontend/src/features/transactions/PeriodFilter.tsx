import { useState } from "react";

import { format } from "date-fns";
import { ChevronDown } from "lucide-react";
import { Popover } from "radix-ui";
import { useTranslation } from "react-i18next";

import { DateRangePicker } from "@/components/ui/calendar.tsx";
import { cn } from "@/lib/utils.ts";

const day = (value: Date) => format(value, "yyyy-MM-dd");

export function periodLabel(from: string, to: string, locale: string): string {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);

  const month = (date: Date) => date.toLocaleDateString(locale, { month: "short" });

  if (start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()) {
    return `${start.getDate()}–${end.getDate()} ${month(end)}`;
  }

  return `${start.getDate()} ${month(start)} – ${end.getDate()} ${month(end)}`;
}

export function PeriodFilter(props: {
  from: string;
  to: string;
  defaults: { from: string; to: string };
  onChange(range: { from: string; to: string }): void;
}) {
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);

  const active = props.from !== props.defaults.from || props.to !== props.defaults.to;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        className={cn(
          "inline-flex h-11 items-center gap-2 rounded-12 border border-border bg-card px-4 text-14 font-semibold text-chip-foreground transition-colors outline-hidden hover:border-border-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring",
          (active || open) && "border-thick border-primary text-selected-foreground",
        )}
      >
        {periodLabel(props.from, props.to, i18n.language)}

        <ChevronDown aria-hidden className="size-4" />
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content align="start" sideOffset={8} className="z-50 outline-hidden">
          <DateRangePicker
            value={{
              from: new Date(`${props.from}T00:00:00`),
              to: new Date(`${props.to}T00:00:00`),
            }}
            onApply={(range) => {
              if (range.from && range.to) {
                props.onChange({ from: day(range.from), to: day(range.to) });
              }

              setOpen(false);
            }}
            onReset={() => {
              props.onChange(props.defaults);
              setOpen(false);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function periodTitle(from: string, to: string, locale: string): string {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  const lastDay = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();

  if (start.getDate() !== 1 || end.getDate() !== lastDay || end.getMonth() !== start.getMonth()) {
    return periodLabel(from, to, locale);
  }

  const month = start.toLocaleDateString(locale, { month: "long" });

  return `${month.charAt(0).toUpperCase()}${month.slice(1)} ${start.getFullYear()}`;
}
