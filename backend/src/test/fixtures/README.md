# Contract fixtures

Answers of the bank APIs, used by `modules/**/contract.test.ts` to check that
our parsers accept what the banks really send.

- `nbu-exchange-2026-12-10.json`: recorded from
  `https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?date=20261210&json`
  on 2026-12-14. All 45 entries, including metals, the SDR and the `special`
  marker on USD. The NBU also answers weekends and past holidays with the rate
  in force (same value as the previous working day); it answers an empty list
  only for a date not yet published.
- `monobank-currency-2026-12-14.json`: six entries recorded from
  `https://api.monobank.ua/bank/currency` on 2026-12-14: buy/sell pairs, pairs
  with `rateCross` only, and a pair not quoted against UAH. The real list has
  107 entries.
- `monobank-personal-docs.json`: the sample bodies of the Personal API
  documentation (v250818), completed with the account fields the documentation
  names. **Not recorded from a real account.** Replace with a redacted real
  answer after the first live run (see `monobank.live.test.ts`).

To record again, open the URL in a browser and save the JSON. Never put a real
token, IBAN or personal name in a fixture.
