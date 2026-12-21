import { normalizeText } from "../../shared/text/normalize.js";

const MAX_KEY_LENGTH = 100;

const LOCATIONS = new Set(
  "ua ukr ukraine україна kyiv kiev київ lviv львів odesa odessa одеса dnipro дніпро kharkiv харків".split(
    " ",
  ),
);

// Money sent between people: wire transfers and the codes banks use for card-to-card payments.
const TRANSFER_MCC = /^(4829|6012|653[678]|6540)$/;

const PERSONAL = [
  // How a bank words a transfer, including one's own cards and accounts.
  /^(від|для|переказ|перевод|поповнення|transfer|from|to|p24)(?![\p{L}])/u,
  /^(з|на) (\p{L}+ )?(карт|рахун|счет|счёт)/u,
  // A sole proprietor is a person, and the description carries their name.
  /(?<![\p{L}])(фоп|fop|фізична особа|чп|спд)(?![\p{L}])/u,
  // Initials, as in "яна к." or "denov s.g.".
  /(?<![\p{L}.])(\p{L}\.)+(?![\p{L}])/u,
  // Patronymics.
  /(ович|йович|евич|євич|івна|ївна|овна|евна|євна)(?![\p{L}])/u,
];

export function merchantKey(description: string): string {
  const words = normalizeText(description)
    .replace(/\S+@\S+/g, " ")
    .replace(/(https?:\/\/|www\.)/g, " ")
    .replace(/[*#№"'«»(),;:|\\/_]+/g, " ")
    .split(" ")
    .filter((word) => /\p{L}/u.test(word) && !/\d{3}/.test(word));

  while (words.length > 1 && LOCATIONS.has(words.at(-1) as string)) words.pop();

  return words.join(" ").slice(0, MAX_KEY_LENGTH).trim();
}

export function ruleKey(key: string): string {
  const [first = ""] = key.split(" ");

  return first.length >= 3 ? first : key;
}

/**
 * Whether a payment may name a private person, and so must not be sent to the LLM. A first name
 * alone, with no transfer code from the bank, cannot be told from a shop and is not caught.
 */
export function looksPersonal(key: string, mcc: string | null = null): boolean {
  return TRANSFER_MCC.test(mcc ?? "") || PERSONAL.some((pattern) => pattern.test(key));
}
