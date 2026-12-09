import { useTranslation } from "react-i18next";
import { Field } from "@/components/Field.tsx";
import { Input } from "@/components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import type { MappingForm } from "./mapping.ts";

const DATE_FORMATS = ["ISO", "DD.MM.YYYY", "DD/MM/YYYY", "MM/DD/YYYY"] as const;

const DATE_FORMAT_KEY = {
  ISO: "iso",
  "DD.MM.YYYY": "dotDayFirst",
  "DD/MM/YYYY": "slashDayFirst",
  "MM/DD/YYYY": "slashMonthFirst",
} as const;

/** Form-field look of a native select (46px, as the inputs). */
const SELECT = "h-11.5 rounded-12 border-border bg-field px-3.5 text-15 font-semibold";

const SEPARATORS = ["auto", ".", ","] as const;

/** The column mapping of the generic format: which column holds what. */
export function GenericMappingFields(props: {
  value: MappingForm;
  onChange: (value: MappingForm) => void;
}) {
  const { t } = useTranslation();
  const { value, onChange } = props;

  const set = <K extends keyof MappingForm>(key: K, next: MappingForm[K]) =>
    onChange({ ...value, [key]: next });

  const text = (
    key: keyof MappingForm & string,
    label: string,
    hint?: string,
    placeholder?: string,
  ) => (
    <Field id={`mapping-${key}`} label={label} {...(hint ? { hint } : {})}>
      <Input
        id={`mapping-${key}`}
        className="h-11.5"
        {...(placeholder ? { placeholder } : {})}
        value={value[key as "date"]}
        onChange={(event) => set(key as "date", event.target.value)}
      />
    </Field>
  );

  return (
    <fieldset className="grid gap-4 rounded-16 border border-border bg-field p-4">
      <legend className="sr-only">{t("imports.mapping.title")}</legend>

      <p className="text-13 leading-normal text-muted-soft">{t("imports.mapping.intro")}</p>

      <div className="grid gap-3 sm:grid-cols-3">
        {text("date", t("imports.mapping.date"), undefined, t("imports.placeholders.date"))}

        {text(
          "description",
          t("imports.mapping.description"),
          undefined,
          t("imports.placeholders.description"),
        )}

        {value.amountMode === "single" ? (
          text(
            "amount",
            t("imports.mapping.amount"),
            t("imports.mapping.amountHint"),
            t("imports.placeholders.amount"),
          )
        ) : (
          <>
            {text("debit", t("imports.mapping.debit"))}

            {text("credit", t("imports.mapping.credit"))}
          </>
        )}
      </div>

      <details className="grid gap-4">
        <summary className="cursor-pointer text-13 font-bold text-accent-text">
          {t("imports.mappingMore")}
        </summary>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {text("headerRow", t("imports.mapping.headerRow"), t("imports.mapping.headerRowHint"))}

          <Field id="mapping-dateFormat" label={t("imports.mapping.dateFormat")}>
            <NativeSelect
              id="mapping-dateFormat"
              className="w-full"
              fieldClassName={SELECT}
              value={value.dateFormat}
              onChange={(event) =>
                set("dateFormat", DATE_FORMATS.find((f) => f === event.target.value) ?? "ISO")
              }
            >
              {DATE_FORMATS.map((format) => (
                <NativeSelectOption key={format} value={format}>
                  {t(`imports.mapping.dateFormats.${DATE_FORMAT_KEY[format]}`)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>

          {text("time", t("imports.mapping.time"), t("imports.mapping.timeHint"))}

          {text("timeZone", t("imports.mapping.timeZone"), t("imports.mapping.timeZoneHint"))}

          <Field id="mapping-amountMode" label={t("imports.mapping.amountMode")}>
            <NativeSelect
              id="mapping-amountMode"
              className="w-full"
              fieldClassName={SELECT}
              value={value.amountMode}
              onChange={(event) =>
                set("amountMode", event.target.value === "split" ? "split" : "single")
              }
            >
              <NativeSelectOption value="single">
                {t("imports.mapping.amountSingle")}
              </NativeSelectOption>
              <NativeSelectOption value="split">
                {t("imports.mapping.amountSplit")}
              </NativeSelectOption>
            </NativeSelect>
          </Field>

          {value.amountMode === "single" ? (
            <label className="flex items-center gap-2 self-end pb-2 text-14">
              <input
                type="checkbox"
                checked={value.invertSign}
                onChange={(event) => set("invertSign", event.target.checked)}
              />
              {t("imports.mapping.invertSign")}
            </label>
          ) : null}

          {text("currency", t("imports.mapping.currency"), t("imports.mapping.currencyHint"))}

          {text("settlement", t("imports.mapping.settlement"), t("imports.mapping.settlementHint"))}

          {text("externalId", t("imports.mapping.externalId"), t("imports.mapping.externalIdHint"))}

          <Field id="mapping-decimalSeparator" label={t("imports.mapping.decimalSeparator")}>
            <NativeSelect
              id="mapping-decimalSeparator"
              className="w-full"
              fieldClassName={SELECT}
              value={value.decimalSeparator}
              onChange={(event) =>
                set("decimalSeparator", SEPARATORS.find((s) => s === event.target.value) ?? "auto")
              }
            >
              {SEPARATORS.map((separator) => (
                <NativeSelectOption key={separator} value={separator}>
                  {t(
                    `imports.mapping.separators.${separator === "." ? "dot" : separator === "," ? "comma" : "auto"}`,
                  )}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        </div>
      </details>
    </fieldset>
  );
}
