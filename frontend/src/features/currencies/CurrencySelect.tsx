import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useApi } from "@/app/api-context.ts";
import { Button } from "@/components/ui/button.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { activeLanguage } from "@/i18n/index.ts";
import { currencyLabel } from "./currency-names.ts";
import { currenciesQueryOptions } from "./queries.ts";

interface CurrencySelectProps {
  id: string;
  value: string;
  onChange(code: string): void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  /** Only the code in the options, for tight places such as the header. */
  compact?: boolean;
  className?: string;
  /** Classes of the select itself, for a form-field look. */
  fieldClassName?: string;
}

/**
 * Currency picker fed by GET /api/v1/currencies, with names in the app
 * language. While the list loads or if it fails, only the current value is
 * offered, so a form can still be submitted with it.
 */
export function CurrencySelect(props: CurrencySelectProps) {
  const api = useApi();
  const { t, i18n } = useTranslation();
  const language = activeLanguage(i18n);
  const currencies = useQuery(currenciesQueryOptions(api));

  const codes = currencies.data?.map((c) => c.code) ?? [props.value];
  const options = codes.includes(props.value) ? codes : [props.value, ...codes];

  return (
    <div className="grid gap-1.5">
      <NativeSelect
        id={props.id}
        className={props.className ?? "w-full"}
        {...(props.fieldClassName ? { fieldClassName: props.fieldClassName } : {})}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        disabled={props.disabled === true || currencies.isPending}
        aria-invalid={props.invalid === true ? true : undefined}
        aria-describedby={props.describedBy}
      >
        {options.map((code) => (
          <NativeSelectOption key={code} value={code}>
            {props.compact ? code : currencyLabel(code, language, t)}
          </NativeSelectOption>
        ))}
      </NativeSelect>

      {currencies.isPending ? (
        <p className="text-xs text-muted-foreground">{t("currencies.loading")}</p>
      ) : null}

      {currencies.isError ? (
        <p className="flex items-center gap-2 text-xs text-destructive">
          {t("currencies.loadError")}
          <Button type="button" variant="link" size="xs" onClick={() => void currencies.refetch()}>
            {t("common.retry")}
          </Button>
        </p>
      ) : null}
    </div>
  );
}
