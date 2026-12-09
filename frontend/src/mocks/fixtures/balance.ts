/** Total balance per day. Amounts are decimal strings, like the API returns money. */
export interface BalancePoint {
  date: string;
  balance: string;
}

export const balanceSeriesFixture: BalancePoint[] = [
  { date: "2026-11-10", balance: "31200.00" },
  { date: "2026-11-13", balance: "29850.40" },
  { date: "2026-11-16", balance: "33410.00" },
  { date: "2026-11-19", balance: "32100.75" },
  { date: "2026-11-22", balance: "35980.20" },
  { date: "2026-11-25", balance: "34210.00" },
  { date: "2026-11-28", balance: "38640.90" },
  { date: "2026-12-01", balance: "37120.00" },
  { date: "2026-12-04", balance: "40755.30" },
  { date: "2026-12-07", balance: "42180.50" },
];
