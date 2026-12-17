import type { Wallet } from "@/api/schemas.ts";

export const walletsFixture: Wallet[] = [
  {
    id: "00000000-0000-4000-8000-0000000000a1",
    name: "Main card",
    type: "bank_card",
    currency: "UAH",
    initial_balance: "10000.00",
    balance: "42180.50",
    source: "manual",
    kind: "regular",
    archived: false,
  },
  {
    id: "00000000-0000-4000-8000-0000000000a2",
    name: "Cash",
    type: "cash",
    currency: "UAH",
    initial_balance: "500.00",
    balance: "1250.00",
    source: "manual",
    kind: "regular",
    archived: false,
  },
];
