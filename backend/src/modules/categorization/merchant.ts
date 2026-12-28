import { normalizeText } from "../../shared/text/normalize.js";

import { FIRST_NAMES } from "./first-names.data.js";

const MAX_KEY_LENGTH = 100;

const LOCATIONS = new Set(
  "ua ukr ukraine україна kyiv kiev київ lviv львів odesa odessa одеса dnipro дніпро kharkiv харків".split(
    " ",
  ),
);

const TRANSFER_MCC = /^(4829|6012|653[678]|6540)$/;

const PERSONAL = [
  /^(від|для|переказ|перевод|поповнення|transfer|from|to|p24)(?![\p{L}])/u,
  /^(з|на) (\p{L}+ )?(карт|рахун|счет|счёт)/u,
  /(?<![\p{L}])(фоп|fop|фізична особа|чп|спд)(?![\p{L}])/u,
  /(?<![\p{L}.])(\p{L}\.)+(?![\p{L}])/u,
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

export function caseFromDescription(name: string, description: string): string {
  const words = new Map(
    (description.match(/[\p{L}\p{N}]+/gu) ?? []).map((word) => [word.toLowerCase(), word]),
  );

  return name.replace(/[\p{L}\p{N}]+/gu, (word) => words.get(word.toLowerCase()) ?? word);
}

export function ruleKey(key: string): string {
  const [first = ""] = key.split(" ");

  return first.length >= 3 ? first : key;
}

const BUSINESS = new Set(
  (
    "market shop store cafe coffee pizza sushi bar pharmacy bakery food studio club hotel taxi auto " +
    "маркет магазин крамниця кафе кава піца суші бар аптека пекарня їжа студія клуб готель таксі авто " +
    "супермаркет ресторан салон центр пошта банк"
  ).split(" "),
);

const SURNAME =
  /(енко|єнко|чук|щук|юк|ук|ишин|ський|цький|зький|ська|цька|зька|enko|chuk|shchuk|iuk|yuk|ishyn|yshyn|skyi|skiy|sky|tsky|skyy|ska|tska)$/u;

function looksLikeFullName(key: string): boolean {
  const words = key.split(" ");

  if (words.length < 2 || words.length > 3) return false;

  if (!words.every((word) => /^\p{L}[\p{L}'’ʼ-]*$/u.test(word))) return false;

  if (words.some((word) => BUSINESS.has(word))) return false;

  return words.some((word) => FIRST_NAMES.has(word) || (word.length >= 5 && SURNAME.test(word)));
}

/**
 * Whether a payment may name a private person, and so must not be sent to the LLM. A bank's MCC
 * says the payee is a business, so names are only looked for without one. A first name alone
 * cannot be told from a shop, and no list of names is complete: consent is the real protection.
 */
export function looksPersonal(key: string, mcc: string | null = null): boolean {
  if (TRANSFER_MCC.test(mcc ?? "") || PERSONAL.some((pattern) => pattern.test(key))) return true;

  return !mcc && looksLikeFullName(key);
}
