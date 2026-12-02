import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CurrencySelect } from "./CurrencySelect.tsx";

const STORAGE_KEY = "display-currency";

/** A saved choice, or null. A harmless preference: the code is validated, nothing else is kept. */
function readChoice(): string | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);

    return value && /^[A-Z]{3}$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

interface DisplayCurrencyState {
  /** The currency amounts are also shown in; undefined until the profile has loaded. */
  currency: string | undefined;
  choose(code: string): void;
}

const DisplayCurrencyContext = createContext<DisplayCurrencyState>({
  currency: undefined,
  choose: () => undefined,
});

/** The display currency defaults to the user's base currency until they pick another. */
export function DisplayCurrencyProvider(props: {
  baseCurrency: string | undefined;
  children: ReactNode;
}) {
  const [choice, setChoice] = useState(readChoice);
  const currency = choice ?? props.baseCurrency;

  const value = useMemo<DisplayCurrencyState>(
    () => ({
      currency,
      choose(code) {
        setChoice(code);

        try {
          localStorage.setItem(STORAGE_KEY, code);
        } catch {
          // Private mode: the choice then lasts until the page is closed.
        }
      },
    }),
    [currency],
  );

  return <DisplayCurrencyContext value={value}>{props.children}</DisplayCurrencyContext>;
}

export function useDisplayCurrency(): DisplayCurrencyState {
  return useContext(DisplayCurrencyContext);
}

/** Header control that switches the display currency for every view. */
export function DisplayCurrencySwitcher() {
  const { t } = useTranslation();
  const { currency, choose } = useDisplayCurrency();

  if (!currency) return null;

  return (
    <div className="flex items-center gap-2">
      <label htmlFor="display-currency" className="text-muted-foreground">
        {t("currencies.display")}
      </label>

      <div className="w-28">
        <CurrencySelect id="display-currency" value={currency} onChange={choose} compact />
      </div>
    </div>
  );
}
