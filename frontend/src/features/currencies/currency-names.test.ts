import { describe, expect, it } from "vitest";
import { createI18n, type Language } from "@/i18n/index.ts";
import { currencyLabel, currencyName } from "./currency-names.ts";

/**
 * The list GET /api/v1/currencies returns (backend SUPPORTED_CURRENCIES,
 * 2026-11-30). Update it when the backend table changes.
 */
const SUPPORTED_CURRENCIES = [
  "AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BGN BIF BMD BND BOB BRL BSD BTN",
  "BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB",
  "EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IRR ISK",
  "JMD JPY KES KGS KHR KMF KPW KRW KYD KZT LAK LBP LKR LRD LSL MAD MDL MGA MKD MMK",
  "MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR",
  "PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC",
  "SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VED VES VND VUV WST",
  "XAF XCD XCG XOF XPF YER ZAR ZMW ZWG",
]
  .join(" ")
  .split(" ");

const LANGUAGES: Language[] = ["en", "uk"];

describe("currency names", () => {
  it.each(LANGUAGES)("names every supported currency in %s", (language) => {
    const { t } = createI18n(language);
    const unnamed = SUPPORTED_CURRENCIES.filter((code) => currencyName(code, language, t) === code);

    expect(unnamed).toEqual([]);
  });

  it("follows the app language, not the browser locale", () => {
    expect(currencyName("UAH", "en", createI18n("en").t)).toBe("Ukrainian Hryvnia");
    expect(currencyName("UAH", "uk", createI18n("uk").t)).toBe("українська гривня");
    expect(currencyName("USD", "uk", createI18n("uk").t)).toBe("долар США");
  });

  it.each([
    ["SLE", "Sierra Leonean Leone", "леоне Сьєрра-Леоне"],
    ["VED", "Venezuelan Digital Bolívar", "цифровий венесуельський болівар"],
    ["XCG", "Caribbean Guilder", "карибський гульден"],
    ["ZWG", "Zimbabwe Gold", "зімбабвійське золото"],
  ])("uses the explicit names for %s, which some ICU versions lack", (code, enName, ukName) => {
    expect(currencyName(code, "en", createI18n("en").t)).toBe(enName);
    expect(currencyName(code, "uk", createI18n("uk").t)).toBe(ukName);
  });

  it("builds option labels and falls back to the bare code", () => {
    const { t } = createI18n("en");

    expect(currencyLabel("EUR", "en", t)).toBe("EUR — Euro");
    expect(currencyLabel("QQQ", "en", t)).toBe("QQQ");
  });
});
