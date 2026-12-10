import { format } from "date-fns";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  categoryKindSchema,
  type Category,
  type CategoryKind,
  type Wallet,
} from "@/api/schemas.ts";
import { Button } from "@/components/ui/button.tsx";
import { DateRangePicker, presetRange } from "@/components/ui/calendar.tsx";
import { Chip } from "@/components/ui/chip.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet.tsx";
import { categoryName } from "@/features/categories/category-names.ts";
import { type FilterValues } from "./filters.ts";

type PresetKey = "thisMonth" | "lastMonth" | "threeMonths";

const PRESETS: readonly PresetKey[] = ["thisMonth", "lastMonth", "threeMonths"];

const day = (date: Date) => format(date, "yyyy-MM-dd");

function Section(props: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-2.5">
      <span className="text-13 font-semibold text-muted-foreground">{props.label}</span>

      <div className="flex flex-wrap gap-2">{props.children}</div>
    </div>
  );
}

/** Mobile filters: chips for type, wallet, category and period, applied with one button. */
export function TransactionFiltersSheet(props: {
  open: boolean;
  onOpenChange(open: boolean): void;
  values: FilterValues;
  /** What "Reset" returns to. */
  defaults: FilterValues;
  onApply(values: FilterValues): void;
  wallets: readonly Wallet[];
  categories: readonly Category[];
  /** How many transactions are loaded now, for the button label. */
  count: number;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(props.values);
  const [today] = useState(() => new Date());
  const [custom, setCustom] = useState(false);

  const set = (change: Partial<FilterValues>) => setDraft({ ...draft, ...change });

  const presetMatches = (key: PresetKey) => {
    const range = presetRange(key, today);

    return draft.from === day(range.from) && draft.to === day(range.to);
  };

  const hasPreset = PRESETS.some(presetMatches);

  function pick(value: string, key: "walletId" | "categoryId") {
    set({ [key]: draft[key] === value ? "" : value });
  }

  return (
    <Sheet
      open={props.open}
      onOpenChange={(open) => {
        // Open with the applied filters, not an abandoned draft.
        if (open) setDraft(props.values);

        props.onOpenChange(open);
      }}
    >
      <SheetContent>
        <div className="flex items-center justify-between">
          <SheetTitle className="text-20">{t("transactions.filters.title")}</SheetTitle>

          <button
            type="button"
            className="text-13 font-bold text-accent-text outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring"
            onClick={() => {
              setDraft(props.defaults);
              setCustom(false);
            }}
          >
            {t("transactions.filters.reset")}
          </button>
        </div>

        <SheetDescription className="sr-only">{t("transactions.filters.title")}</SheetDescription>

        <Section label={t("transactions.filters.typeLabel")}>
          {(
            ["", ...categoryKindSchema.options.toReversed()] as const satisfies readonly (
              | ""
              | CategoryKind
            )[]
          ).map((kind) => (
            <Chip
              key={kind}
              variant={draft.type === kind ? "selected" : "default"}
              onClick={() => set({ type: kind })}
            >
              {kind === ""
                ? t("transactions.filters.all")
                : t(`transactions.filters.kinds.${kind}`)}
            </Chip>
          ))}
        </Section>

        <Section label={t("transactions.filters.review")}>
          <Chip
            variant={draft.flag === "flagged" ? "selected" : "default"}
            aria-pressed={draft.flag === "flagged"}
            onClick={() => set({ flag: draft.flag === "flagged" ? "" : "flagged" })}
          >
            {t("transactions.filters.flagged")}
          </Chip>
        </Section>

        <Section label={t("transactions.filters.wallets")}>
          {props.wallets.map((wallet) => (
            <Chip
              key={wallet.id}
              variant={draft.walletId === wallet.id ? "selected" : "default"}
              onClick={() => pick(wallet.id, "walletId")}
            >
              {wallet.name}
            </Chip>
          ))}
        </Section>

        <Section label={t("transactions.filters.categories")}>
          {props.categories.map((category) => (
            <Chip
              key={category.id}
              variant={draft.categoryId === category.id ? "selected" : "default"}
              onClick={() => pick(category.id, "categoryId")}
            >
              {categoryName(category, t)}
            </Chip>
          ))}
        </Section>

        <Section label={t("transactions.filters.period")}>
          {PRESETS.map((key) => (
            <Chip
              key={key}
              variant={presetMatches(key) ? "selected" : "default"}
              onClick={() => {
                const range = presetRange(key, today);

                setCustom(false);
                set({ from: day(range.from), to: day(range.to) });
              }}
            >
              {t(`transactions.filters.presets.${key}`)}
            </Chip>
          ))}

          <Chip
            variant={custom || (draft.from !== "" && !hasPreset) ? "selected" : "default"}
            onClick={() => setCustom(true)}
          >
            {t("transactions.filters.customRange")}
          </Chip>
        </Section>

        {custom ? (
          <DateRangePicker
            value={
              draft.from && draft.to
                ? {
                    from: new Date(`${draft.from}T00:00:00`),
                    to: new Date(`${draft.to}T00:00:00`),
                  }
                : undefined
            }
            onApply={(range) => {
              if (range.from && range.to) set({ from: day(range.from), to: day(range.to) });

              setCustom(false);
            }}
            onReset={() => {
              set({ from: "", to: "" });
              setCustom(false);
            }}
          />
        ) : null}

        <Button
          size="lg"
          onClick={() => {
            props.onApply(draft);
            props.onOpenChange(false);
          }}
        >
          {t("transactions.filters.show", { count: props.count })}
        </Button>
      </SheetContent>
    </Sheet>
  );
}
