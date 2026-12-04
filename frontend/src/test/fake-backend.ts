/**
 * In-memory stand-in for the backend's endpoints,
 * used through the API client's injectable fetch. Mirrors the shapes in
 * docs/auth.md. The refresh "cookie" is modelled as a flag because the
 * browser, not the client code, handles it.
 */
export interface RecordedRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string | undefined;
  credentials: RequestCredentials | undefined;
}

export const testUser = {
  id: "8b3e6d1c-5d3a-4f7e-9d61-2f0c4a1b7e55",
  email: "nick@example.com",
  base_currency: "UAH",
  timezone: "Europe/Kyiv",
  created_at: "2026-11-30T09:00:00.000Z",
  updated_at: "2026-11-30T09:00:00.000Z",
};

export const testCurrencies = [
  { code: "EUR", minor_units: 2 },
  { code: "JPY", minor_units: 0 },
  { code: "UAH", minor_units: 2 },
  { code: "USD", minor_units: 2 },
];

const PASSWORD = "correct horse";

export const testCategories = [
  { id: "cat-groceries", kind: "expense", is_system: true, slug: "groceries", name: null },
  { id: "cat-salary", kind: "income", is_system: true, slug: "salary", name: null },
];

export const testWallet = {
  id: "wallet-1",
  name: "Mono card",
  type: "bank_card",
  currency: "UAH",
  initial_balance: "1000.00",
  balance: "1000.00",
  source: "manual",
  archived: false,
};

type Row = Record<string, unknown> & { id: string };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function error(status: number, code: string, message: string, details?: unknown[]): Response {
  return json(status, { error: { code, message, ...(details ? { details } : {}) } });
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

export function fakeBackend() {
  const requests: RecordedRequest[] = [];
  const validTokens = new Set<string>();
  let issued = 0;
  let user = { ...testUser };
  let registered = false;

  let categories: Row[] = [...testCategories];
  let nextId = 0;

  /** The wallet, category and transaction endpoints; authorization is already checked. */
  function money(method: string, url: URL, payload: Record<string, unknown>): Response {
    const [, , , collection, id] = url.pathname.split("/");

    if (collection === "wallets") {
      if (method === "GET") {
        const currency = url.searchParams.get("display_currency");

        return json(200, {
          wallets: state.wallets.map((wallet) =>
            currency && state.convertWallet
              ? { ...wallet, converted_balance: state.convertWallet(wallet, currency) }
              : wallet,
          ),
        });
      }

      if (method === "POST" && !id) {
        const wallet = {
          ...testWallet,
          ...payload,
          id: `new-${(nextId += 1)}`,
          balance: payload.initial_balance as string,
        };

        state.wallets = [...state.wallets, wallet];

        return json(201, wallet);
      }
    }

    if (collection === "categories") {
      if (method === "GET") return json(200, { categories });

      if (method === "POST") {
        if (categories.some((c) => c.name === payload.name)) {
          return error(409, "category_exists", "A category with this name already exists");
        }

        const category = { ...payload, id: `new-${(nextId += 1)}`, is_system: false, slug: null };

        categories = [...categories, category];

        return json(201, category);
      }

      if (method === "DELETE") {
        categories = categories.filter((c) => c.id !== id);

        return new Response(null, { status: 204 });
      }
    }

    if (collection === "analytics") {
      const kind = url.pathname.split("/")[4];

      state.analyticsQueries.push(url.searchParams);

      const answer = kind === "summary" ? state.analyticsSummary : state.analyticsTrends;

      if (!answer) return error(500, "internal_error", "No analytics configured");

      return json(200, {
        ...answer,
        display_currency: url.searchParams.get("display_currency") ?? answer.display_currency,
      });
    }

    if (collection === "transactions" && url.pathname.endsWith("/transfer")) {
      const row = state.transactions.find((t) => t.id === id);

      if (!row) return error(404, "transaction_not_found", "Transaction not found");

      if (method === "PUT") {
        const otherId = payload.transfer_transaction_id as string;
        const other = state.transactions.find((t) => t.id === otherId);

        if (!other) return error(404, "transaction_not_found", "Transaction not found");

        if (row.wallet_id === other.wallet_id) {
          return error(400, "transfer_same_wallet", "Different wallets required");
        }

        row.transfer_transaction_id = other.id;
        other.transfer_transaction_id = row.id;

        return json(200, { transaction: row, counterpart: other });
      }

      if (method === "DELETE") {
        const other = state.transactions.find((t) => t.id === row.transfer_transaction_id);

        row.transfer_transaction_id = null;

        if (other) other.transfer_transaction_id = null;

        return json(200, { transaction: row, ...(other ? { counterpart: other } : {}) });
      }
    }

    if (collection === "transactions") {
      if (method === "GET") {
        const start = Number(url.searchParams.get("cursor") ?? "0");
        const end = start + state.pageSize;

        state.transactionQueries.push(url.searchParams);

        const transfer = url.searchParams.get("transfer");
        const type = url.searchParams.get("type");

        const matching = state.transactions.filter(
          (row) =>
            (transfer === "unlinked" ? !row.transfer_transaction_id : true) &&
            (transfer === "linked" ? Boolean(row.transfer_transaction_id) : true) &&
            (type === "income" ? !String(row.settlement_amount).startsWith("-") : true) &&
            (type === "expense" ? String(row.settlement_amount).startsWith("-") : true),
        );

        return json(200, {
          transactions: matching.slice(start, end).map((row) => {
            const currency = url.searchParams.get("display_currency");

            return currency && state.convertTransaction
              ? { ...row, converted: state.convertTransaction(row, currency) }
              : row;
          }),
          next_cursor: end < matching.length ? String(end) : null,
        });
      }

      if (method === "POST") {
        const transaction = {
          category_id: null,
          ...payload,
          id: `new-${(nextId += 1)}`,
          occurred_at: "2026-12-01T09:00:00.000Z",
          source: "manual",
          settlement_amount: payload.settlement_amount ?? payload.amount,
          settlement_currency: "UAH",
          merchant_name: null,
        };

        state.transactions = [transaction, ...state.transactions];

        return json(201, transaction);
      }

      if (method === "PATCH") {
        state.transactions = state.transactions.map((t) =>
          t.id === id ? { ...t, ...payload } : t,
        );

        return json(
          200,
          state.transactions.find((t) => t.id === id),
        );
      }

      if (method === "DELETE") {
        state.transactions = state.transactions.filter((t) => t.id !== id);

        return new Response(null, { status: 204 });
      }
    }

    return error(404, "not_found", "Route not found");
  }

  const state = {
    wallets: [] as Row[],
    transactions: [] as Row[],
    pageSize: 50,
    /** Answers of GET /analytics/summary and /trends; the display currency is echoed from the query. */
    analyticsSummary: null as Record<string, unknown> | null,
    analyticsTrends: null as Record<string, unknown> | null,
    analyticsQueries: [] as URLSearchParams[],
    transactionQueries: [] as URLSearchParams[],
    /** Builds the `converted` field of a transaction when display_currency is asked for. */
    convertTransaction: null as ((row: Row, currency: string) => unknown) | null,
    /** The same for a wallet's `converted_balance`. */
    convertWallet: null as ((row: Row, currency: string) => unknown) | null,
    hasRefreshCookie: false,
    down: false,
    malformedMe: false,
    /** Holds PATCH /users/me until released, to observe the pending state. */
    holdUpdates: null as Promise<void> | null,

    get validToken(): string {
      return `token-${issued}`;
    },

    expireAccessToken(): void {
      validTokens.clear();
    },

    count(method: string, path: string): number {
      return requests.filter((r) => r.method === method && r.path === path).length;
    },

    lastRequest(method: string, path: string): RecordedRequest | undefined {
      return requests.findLast((r) => r.method === method && r.path === path);
    },

    requests,

    fetch: async (input: string, init: RequestInit = {}): Promise<Response> => {
      const method = init.method ?? "GET";
      const headers = Object.fromEntries(
        Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [
          k.toLowerCase(),
          v,
        ]),
      );
      const body = typeof init.body === "string" ? init.body : undefined;

      requests.push({ method, path: input, headers, body, credentials: init.credentials });

      if (state.down) throw new TypeError("Failed to fetch");

      const authorized = () =>
        validTokens.has((headers.authorization ?? "").replace("Bearer ", ""));

      const issueTokens = () => {
        issued += 1;
        validTokens.add(`token-${issued}`);
        state.hasRefreshCookie = true;

        return {
          token_type: "Bearer",
          access_token: `token-${issued}`,
          expires_in: 900,
          refresh_token_expires_at: "2026-12-30T09:00:00.000Z",
        };
      };

      const payload = body ? (JSON.parse(body) as Record<string, string>) : {};

      switch (`${method} ${input}`) {
        case "POST /api/v1/auth/register": {
          if (!payload.email?.includes("@")) {
            return error(400, "validation_error", "Request validation failed", [
              { path: "body.email", message: "Must be a valid email address" },
            ]);
          }

          if (registered || payload.email === testUser.email) {
            return error(409, "email_taken", "An account with this email already exists");
          }

          registered = true;
          user = {
            ...testUser,
            email: payload.email,
            base_currency: payload.base_currency ?? "UAH",
          };

          return json(201, { user, tokens: issueTokens() });
        }

        case "POST /api/v1/auth/login": {
          if (payload.email !== user.email || payload.password !== PASSWORD) {
            return error(401, "invalid_credentials", "Invalid email or password");
          }

          return json(200, { user, tokens: issueTokens() });
        }

        case "POST /api/v1/auth/refresh": {
          await tick();

          if (!state.hasRefreshCookie) {
            return error(401, "invalid_refresh_token", "Refresh token is missing");
          }

          return json(200, { tokens: issueTokens() });
        }

        case "POST /api/v1/auth/logout": {
          state.hasRefreshCookie = false;
          validTokens.clear();

          return new Response(null, { status: 204 });
        }

        case "GET /api/v1/users/me": {
          if (!authorized()) return error(401, "unauthorized", "Invalid or expired access token");

          return json(200, state.malformedMe ? { id: 1 } : user);
        }

        case "PATCH /api/v1/users/me": {
          if (!authorized()) return error(401, "unauthorized", "Invalid or expired access token");

          if (state.holdUpdates) await state.holdUpdates;

          if (
            payload.base_currency !== undefined &&
            !testCurrencies.some((c) => c.code === payload.base_currency)
          ) {
            return error(400, "validation_error", "Request validation failed", [
              { path: "body.base_currency", message: "Unknown ISO 4217 currency code" },
            ]);
          }

          if (payload.timezone !== undefined && !/^[A-Za-z]+\/[A-Za-z_]+$/.test(payload.timezone)) {
            return error(400, "validation_error", "Request validation failed", [
              { path: "body.timezone", message: "Must be an IANA time zone" },
            ]);
          }

          user = {
            ...user,
            base_currency: payload.base_currency ?? user.base_currency,
            timezone: payload.timezone ?? user.timezone,
          };

          return json(200, user);
        }

        case "GET /api/v1/currencies":
          return json(200, { currencies: testCurrencies });

        default: {
          const url = new URL(input, "http://test");

          if (!/^\/api\/v1\/(wallets|categories|transactions|analytics)\b/.test(url.pathname)) {
            return error(404, "not_found", "Route not found");
          }

          if (!authorized()) return error(401, "unauthorized", "Invalid or expired access token");

          return money(method, url, payload);
        }
      }
    },
  };

  return state;
}
