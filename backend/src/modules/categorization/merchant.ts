import { normalizeText } from "../../shared/text/normalize.js";

const MAX_KEY_LENGTH = 100;

/** Trailing words that say where, not who. */
const LOCATIONS = new Set(
  "ua ukr ukraine україна kyiv kiev київ lviv львів odesa odessa одеса dnipro дніпро kharkiv харків".split(
    " ",
  ),
);

/** Money moved between people: the text is a name, not a merchant. */
const PERSONAL =
  /^(від|для|переказ|перевод|з карт|на карт|поповнення|transfer|from|to)(?![\p{L}])/u;

/**
 * The key a merchant is recognised by. Conservative on purpose: merging two
 * different merchants is worse than keeping two spellings of one apart.
 */
export function merchantKey(description: string): string {
  const words = normalizeText(description)
    .replace(/\S+@\S+/g, " ")
    .replace(/(https?:\/\/|www\.)/g, " ")
    .replace(/[*#№"'«»(),;:|\\/_]+/g, " ")
    .split(" ")
    // Card masks, terminal and order numbers, phones, IBANs, dates.
    .filter((word) => /\p{L}/u.test(word) && !/\d{3}/.test(word));

  while (words.length > 1 && LOCATIONS.has(words.at(-1) as string)) words.pop();

  return words.join(" ").slice(0, MAX_KEY_LENGTH).trim();
}

/**
 * The key a merchant rule is stored under: the first word of the merchant key
 * ("uber" for "uber trip"), so one rule covers the merchant's other spellings.
 * A key of one word, or one that starts with a very short word, is kept whole.
 */
export function ruleKey(key: string): string {
  const [first = ""] = key.split(" ");

  return first.length >= 3 ? first : key;
}

/** True when the text must not leave the system: it is likely about a person. */
export function looksPersonal(key: string): boolean {
  return PERSONAL.test(key);
}
