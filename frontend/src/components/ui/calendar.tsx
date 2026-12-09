import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DayPicker, type DateRange } from "react-day-picker";
import { enUS, uk } from "react-day-picker/locale";
import { addDays, isSameDay, startOfMonth, startOfYear, subMonths } from "date-fns";
import { useTranslation } from "react-i18next";
import { Button } from "./button.tsx";
import { Chip } from "./chip.tsx";

interface FullRange {
  from: Date;
  to: Date;
}

type PresetKey = "thisMonth" | "lastMonth" | "threeMonths" | "year";

/**
 * Preset ranges. The mockup names them but not their exact bounds, so:
 * "3 months" is the current month and the two before it, "year" is 1 January
 * to today. Both end today. To be confirmed with the product owner.
 */
export function presetRange(key: PresetKey, today: Date): FullRange {
  switch (key) {
    case "thisMonth":
      return { from: startOfMonth(today), to: today };
    case "lastMonth": {
      const start = startOfMonth(subMonths(today, 1));

      return { from: start, to: addDays(startOfMonth(today), -1) };
    }
    case "threeMonths":
      return { from: startOfMonth(subMonths(today, 2)), to: today };
    case "year":
      return { from: startOfYear(today), to: today };
  }
}

const PRESETS: readonly PresetKey[] = ["thisMonth", "lastMonth", "threeMonths", "year"];

function sameRange(a: DateRange | undefined, b: FullRange): boolean {
  return Boolean(a?.from && a.to && isSameDay(a.from, b.from) && isSameDay(a.to, b.to));
}

function NavChevron({ orientation }: { orientation?: "up" | "down" | "left" | "right" }) {
  const Icon = orientation === "left" ? ChevronLeft : ChevronRight;

  return <Icon aria-hidden className="size-4" />;
}

/** Date range picker, Monday first, with preset chips and Reset / Apply. */
export function DateRangePicker(props: {
  value?: DateRange | undefined;
  onApply(range: DateRange): void;
  onReset?(): void;
  /** Today, injectable for tests and stories. */
  today?: Date;
}) {
  const { t, i18n } = useTranslation();
  const [today] = useState(() => props.today ?? new Date());
  const locale = i18n.language === "uk" ? uk : enUS;

  const [range, setRange] = useState<DateRange | undefined>(props.value);
  const [month, setMonth] = useState<Date>(props.value?.from ?? today);

  function choose(key: PresetKey) {
    const next = presetRange(key, today);

    setRange(next);
    setMonth(next.from);
  }

  function reset() {
    setRange(undefined);
    props.onReset?.();
  }

  function weekday(date: Date): string {
    const name = new Intl.DateTimeFormat(i18n.language, { weekday: "short" }).format(date);

    return (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 2);
  }

  return (
    <div className="grid w-80 gap-4 rounded-18 border border-border-strong bg-card p-4 text-card-foreground shadow-panel">
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((key) => (
          <Chip
            key={key}
            variant={sameRange(range, presetRange(key, today)) ? "selected" : "default"}
            onClick={() => choose(key)}
          >
            {t(`calendar.${key}`)}
          </Chip>
        ))}
      </div>

      <DayPicker
        mode="range"
        selected={range}
        onSelect={setRange}
        month={month}
        onMonthChange={setMonth}
        weekStartsOn={1}
        locale={locale}
        formatters={{ formatWeekdayName: weekday }}
        labels={{
          labelPrevious: () => t("calendar.previous"),
          labelNext: () => t("calendar.next"),
        }}
        components={{ Chevron: NavChevron }}
        classNames={{
          root: "w-full",
          months: "relative",
          month: "grid gap-3",
          month_caption: "flex h-8 items-center justify-center",
          caption_label: "text-14 font-extrabold",
          nav: "absolute inset-x-0 top-0 flex h-8 items-center justify-between",
          button_previous:
            "flex size-8 items-center justify-center rounded-10 text-muted-foreground outline-hidden hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring",
          button_next:
            "flex size-8 items-center justify-center rounded-10 text-muted-foreground outline-hidden hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring",
          month_grid: "w-full border-collapse",
          weekday: "h-8 text-11 font-bold text-muted-soft",
          day: "p-0 text-center",
          day_button:
            "h-9 w-full rounded-10 text-13 font-semibold tabular-nums outline-hidden hover:bg-hover-strong focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring",
          range_middle: "bg-accent-from/16 text-foreground",
          range_start: "rounded-l-10 bg-primary text-primary-foreground",
          range_end: "rounded-r-10 bg-primary text-primary-foreground",
        }}
      />

      <div className="flex gap-2">
        <Button variant="secondary" className="h-10 flex-1 rounded-10" onClick={reset}>
          {t("calendar.reset")}
        </Button>

        <Button
          className="h-10 flex-1 rounded-10"
          disabled={!range?.from}
          onClick={() =>
            range?.from && props.onApply({ from: range.from, to: range.to ?? range.from })
          }
        >
          {t("calendar.apply")}
        </Button>
      </div>
    </div>
  );
}
