import {
  MonobankError,
  STATEMENT_PAGE_SIZE,
  type MonobankAccount,
  type MonobankClient,
  type StatementItem,
} from "./client.js";

/** Any token starting with this is accepted; everything else is refused, so a real token is never stored. */
export const FAKE_TOKEN_PREFIX = "fake-";

/** The fake cards were "opened" here: there are no movements before it. */
export const FAKE_OPENED_AT = new Date("2024-03-01T00:00:00Z");

export const FAKE_ACCOUNTS: readonly MonobankAccount[] = [
  {
    id: "fake-black-uah",
    type: "black",
    currencyCode: 980,
    balance: 2_540_000,
    creditLimit: 1_000_000,
    maskedPan: ["537541******1234"],
  },
  {
    id: "fake-white-usd",
    type: "white",
    currencyCode: 840,
    balance: 125_000,
    creditLimit: 0,
    maskedPan: ["444111******9876"],
  },
];

/** A fake savings jar: its statement is read by its id, like an account's. */
export const FAKE_JAR = {
  id: "fake-jar-trip",
  title: "Відпустка",
  currencyCode: 980,
  balance: 1_500_000,
} as const;

const DAY_SECONDS = 24 * 60 * 60;

/** One movement per step, cycled in order. The last one is a EUR purchase. */
const PATTERN = [
  { description: "Сільпо", mcc: 5411, amount: -43_250 },
  { description: "Uklon", mcc: 4121, amount: -18_900 },
  { description: "Аптека АНЦ", mcc: 5912, amount: -26_400 },
  { description: "Поповнення картки", mcc: 4829, amount: 500_000 },
  { description: "Booking.com", mcc: 7011, amount: -214_000, operation: [-4_500, 978] as const },
];

/** What moves a jar: top-ups from the card, now and then a small interest. */
const JAR_PATTERN = [
  { description: "З чорної картки", amount: 300_000 },
  { description: "З чорної картки", amount: 200_000 },
  { description: "Відсотки на залишок", amount: 1_850 },
];

/** Movements every 3 days, generated from their time alone: every process sees the same ones. */
function movements(account: MonobankAccount, from: Date, to: Date): StatementItem[] {
  const step = 3 * DAY_SECONDS;
  const opened = FAKE_OPENED_AT.getTime() / 1000;
  const first = Math.max(0, Math.ceil((from.getTime() / 1000 - opened) / step));
  const last = Math.floor((to.getTime() / 1000 - opened) / step);
  const items: StatementItem[] = [];

  for (let index = last; index >= first && items.length < STATEMENT_PAGE_SIZE; index--) {
    const pattern = account.type === "jar" ? JAR_PATTERN : PATTERN;
    const { operation, ...entry } = pattern[index % pattern.length] as (typeof PATTERN)[number];
    const time = opened + index * step;

    items.push({
      ...entry,
      id: `${account.id}-${time}`,
      time,
      hold: false,
      operationAmount: operation?.[0] ?? entry.amount,
      currencyCode: operation?.[1] ?? account.currencyCode,
      balance: account.balance,
    });
  }

  return items;
}

export function createFakeMonobankClient(): MonobankClient {
  const check = (token: string) => {
    if (!token.startsWith(FAKE_TOKEN_PREFIX)) {
      throw new MonobankError("invalid_token", "Monobank refused the token");
    }
  };

  return {
    async getClientInfo(token) {
      check(token);

      return { clientId: "fake-client", accounts: [...FAKE_ACCOUNTS], jars: [FAKE_JAR] };
    },

    async getStatement(token, { accountId, from, to }) {
      check(token);

      const jar = accountId === FAKE_JAR.id ? { ...FAKE_JAR, type: "jar" } : undefined;
      const account = jar
        ? { ...jar, creditLimit: 0, maskedPan: [] as string[] }
        : FAKE_ACCOUNTS.find((candidate) => candidate.id === accountId);

      return account ? movements(account, from, to) : [];
    },

    async setWebhook(token) {
      check(token);
    },
  };
}
