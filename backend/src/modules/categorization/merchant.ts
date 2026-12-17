import { normalizeText } from "../../shared/text/normalize.js";

const MAX_KEY_LENGTH = 100;

const LOCATIONS = new Set(
  "ua ukr ukraine україна kyiv kiev київ lviv львів odesa odessa одеса dnipro дніпро kharkiv харків".split(
    " ",
  ),
);

const PERSONAL =
  /^(від|для|переказ|перевод|з карт|на карт|поповнення|transfer|from|to)(?![\p{L}])/u;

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

export function looksPersonal(key: string): boolean {
  return PERSONAL.test(key);
}
