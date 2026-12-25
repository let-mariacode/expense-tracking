import { Decimal } from "decimal.js";

export interface RecordedRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string | undefined;
  form?: Record<string, string>;
  credentials: RequestCredentials | undefined;
}

export const testUser = {
  id: "8b3e6d1c-5d3a-4f7e-9d61-2f0c4a1b7e55",
  email: "nick@example.com",
  email_verified: true,
  pending_email: null as string | null,
  name: null as string | null,
  base_currency: "UAH",
  timezone: "Europe/Kyiv",
  ai_suggestions: true,
  ai_suggestions_answered: true,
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

/** The code every letter of the fake server carries. */
export const MAILED_CODE = "123456";

const invalidCode = () =>
  new Response(
    JSON.stringify({
      error: { code: "invalid_code", message: "The code is not correct or has expired" },
    }),
    { status: 400, headers: { "content-type": "application/json" } },
  );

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

const size = (row: Record<string, unknown>) => new Decimal(String(row.settlement_amount)).abs();

export function fakeBackend() {
  const requests: RecordedRequest[] = [];

  const validTokens = new Set<string>();

  let issued = 0;
  let user = { ...testUser };
  let registered = false;

  let categories: Row[] = [...testCategories];
  let nextId = 0;

  function money(method: string, url: URL, payload: Record<string, unknown>): Response {
    const [, , , collection, id] = url.pathname.split("/");

    if (collection === "integrations") {
      const status = () => ({
        available: state.monobankAvailable,
        connected: state.monobankConnected,
        status: state.monobankConnected ? "active" : null,
        webhook_registered: state.monobankWebhook,
        next_statement_at: state.monobankNextStatementAt,
        accounts: state.monobankConnected
          ? (state.monobankAccounts ?? [
              {
                wallet_id: "wallet-mono",
                wallet_name: "Monobank black *1234",
                currency: "UAH",
                bank_balance: "25400.00",
                credit_limit: "10000.00",
                history_from: "2026-12-07T09:00:00.000Z",
                last_synced_at: state.monobankPolls > 1 ? "2026-12-07T09:01:00.000Z" : null,
                syncing: state.monobankPolls <= 1,
                loading_history: false,
                archived: false,
                error_code: null,
              },
            ])
          : [],
      });

      if (method === "GET") {
        state.monobankPolls += 1;

        return json(200, status());
      }

      if (method === "DELETE") {
        state.monobankConnected = false;

        return new Response(null, { status: 204 });
      }

      if (url.pathname.endsWith("/sync")) return json(202, status());

      if (!String(payload.token).startsWith("fake-")) {
        return error(400, "invalid_monobank_token", "Refused");
      }

      state.monobankConnected = true;
      state.monobankPolls = 0;

      return json(201, status());
    }

    if (collection === "notifications") {
      if (method === "GET") return json(200, { notifications: state.notifications });

      state.notifications = state.notifications.map((item) =>
        id === "read-all" || item.id === id ? { ...item, read: true } : item,
      );

      return new Response(null, { status: 204 });
    }

    if (url.pathname === "/api/v1/transactions/import/preview" && method === "POST") {
      if (state.previewError) {
        return error(400, state.previewError, "Preview refused");
      }

      state.previews.push({ ...state.lastForm });

      return json(200, state.preview(state.lastForm));
    }

    if (url.pathname === "/api/v1/transactions/import" && method === "POST") {
      state.uploads += 1;

      if (state.uploadError) {
        return error(state.uploadError.status, state.uploadError.code, "Upload refused");
      }

      const item = {
        id: `import-${(nextId += 1)}`,
        wallet_id: state.lastForm.wallet_id ?? "",
        bank_format: state.lastForm.bank_format ?? "privatbank",
        file_kind: state.lastForm.file_name?.endsWith(".csv") ? "csv" : "xlsx",
        original_filename: state.lastForm.file_name ?? "statement.xlsx",
        file_size: 1000,
        status: "pending",
        error: null,
        total_rows: 0,
        imported_count: 0,
        duplicates_skipped: 0,
        skipped_count: 0,
        error_count: 0,
        created_at: "2026-12-04T10:00:00.000Z",
        started_at: null,
        finished_at: null,
        errors: [] as unknown[],
        errors_truncated: false,
      };

      state.imports = [item, ...state.imports];
      state.importPolls.set(item.id, 0);

      return json(202, item);
    }

    if (collection === "imports") {
      if (method === "GET" && !id) return json(200, { imports: state.imports });

      const item = state.imports.find((row) => row.id === id);

      if (!item) return error(404, "import_not_found", "Import not found");

      if (url.pathname.endsWith("/rows")) {
        const status = url.searchParams.get("status");
        const after = Number(url.searchParams.get("after") ?? "0");

        const rows = (state.importRows[item.id] ?? []).filter(
          (row) => row.status === status && Number(row.row_number) > after,
        );

        const page = rows.slice(0, state.importRowsPageSize);

        return json(200, {
          rows: page,
          next_after: rows.length > page.length ? page.at(-1)?.row_number : null,
        });
      }

      const polls = (state.importPolls.get(item.id) ?? 0) + 1;

      state.importPolls.set(item.id, polls);

      if (item.status === "pending" && polls > 1) item.status = "processing";

      if (item.status === "processing" && polls > 2) Object.assign(item, state.importOutcome);

      return json(200, item);
    }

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

      if (method === "PATCH" && id) {
        state.wallets = state.wallets.map((w) => (w.id === id ? { ...w, ...payload } : w));

        return json(
          200,
          state.wallets.find((w) => w.id === id),
        );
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

      if (method === "PATCH") {
        categories = categories.map((c) => (c.id === id ? { ...c, name: payload.name } : c));

        return json(
          200,
          categories.find((c) => c.id === id),
        );
      }

      if (method === "DELETE") {
        categories = categories.filter((c) => c.id !== id);

        return new Response(null, { status: 204 });
      }
    }

    if (collection === "analytics") {
      const kind = url.pathname.split("/")[4];

      state.analyticsQueries.push(url.searchParams);

      if (kind === "top-expenses") {
        const expenses = state.transactions
          .filter((row) => String(row.settlement_amount).startsWith("-"))
          .toSorted((a, b) => size(b).comparedTo(size(a)))
          .slice(0, 5)
          .map((row) => ({ transaction: row, amount: size(row).toFixed(2) }));

        return json(200, {
          display_currency: url.searchParams.get("display_currency") ?? "UAH",
          expenses,
        });
      }

      const answer = kind === "summary" ? state.analyticsSummary : state.analyticsTrends;

      if (!answer) return error(500, "internal_error", "No analytics configured");

      return json(200, {
        ...answer,
        display_currency: url.searchParams.get("display_currency") ?? answer.display_currency,
      });
    }

    if (collection === "merchant-rules" && method === "GET") {
      return json(200, { rules: state.merchantRules });
    }

    if (collection === "merchant-rules" && method === "POST") {
      const rule = {
        id: `rule-${(nextId += 1)}`,
        merchant_key: String(payload.merchant).toLowerCase().split(" ")[0],
        kind: "expense",
        category_id: payload.category_id,
      };

      state.merchantRules.push(rule);

      return json(201, { rule, updated_count: 0 });
    }

    if (collection === "merchant-rules" && method === "DELETE") {
      state.merchantRules = state.merchantRules.filter((rule) => rule.id !== id);

      return new Response(null, { status: 204 });
    }

    if (collection === "transactions" && url.pathname.endsWith("/merchant-rule")) {
      const row = state.transactions.find((t) => t.id === id);

      const rule = {
        id: `rule-${(nextId += 1)}`,
        merchant_key: row?.merchant_key,
        kind: "expense",
        category_id: row?.category_id,
      };

      state.merchantRules.push(rule);

      return json(200, { rule, updated_count: 0 });
    }

    if (collection === "transactions" && url.pathname.endsWith("/restore")) {
      return json(200, {});
    }

    if (collection === "transactions" && url.pathname.endsWith("/splits")) {
      const row = state.transactions.find((t) => t.id === id);

      if (!row) return error(404, "transaction_not_found", "Transaction not found");

      if (method === "PUT") {
        const parts = payload.splits as Record<string, unknown>[];

        row.splits = parts.map((part, index) => ({ id: `${id}-part-${index}`, ...part }));

        return json(200, row);
      }

      row.splits = [];

      return new Response(null, { status: 204 });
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
            (url.searchParams.get("flag") === "flagged" ? Boolean(row.merchant_flag) : true) &&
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

      if (method === "POST" && url.pathname.endsWith("/transactions/transfer")) {
        const side = (walletId: unknown, amount: string, other: string, own: string) => ({
          category_id: null,
          id: own,
          wallet_id: walletId,
          amount,
          settlement_amount: amount,
          settlement_currency: "UAH",
          currency: "UAH",
          description: payload.description,
          occurred_at: "2026-12-01T09:00:00.000Z",
          source: "manual",
          merchant_name: null,
          transfer_transaction_id: other,
        });

        const [out, incoming] = [`new-${(nextId += 1)}`, `new-${(nextId += 1)}`];

        const transaction = side(payload.from_wallet_id, `-${payload.amount}`, incoming, out);

        const counterpart = side(
          payload.to_wallet_id,
          String(payload.received_amount ?? payload.amount),
          out,
          incoming,
        );

        state.transactions = [transaction, counterpart, ...state.transactions];

        return json(201, { transaction, counterpart });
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
        const { refund_of: refundOf, ...fields } = payload;

        state.transactions = state.transactions.map((t) =>
          t.id === id
            ? {
                ...t,
                ...fields,
                ...(refundOf === undefined ? {} : { refund_of_transaction_id: refundOf }),
              }
            : t,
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
    merchantRules: [] as Record<string, unknown>[],
    monobankWebhook: false,
    monobankAccounts: null as Record<string, unknown>[] | null,
    monobankAvailable: true,
    mailAvailable: true,
    unverified: false,
    /** Registration then sends a code first, as a server that can send mail does. */
    registerNeedsCode: false,
    /** The next login reports that it took back the deletion of the account. */
    accountRestored: false,
    emailNeedsConfirmation: false,
    monobankConnected: false,
    monobankPolls: 0,
    monobankNextStatementAt: null as string | null,
    imports: [] as Row[],
    importRows: {} as Record<string, Record<string, unknown>[]>,
    importRowsPageSize: 100,
    importOutcome: {
      status: "completed",
      total_rows: 3,
      imported_count: 3,
      duplicates_skipped: 0,
      skipped_count: 0,
      error_count: 0,
    } as Record<string, unknown>,
    importPolls: new Map<string, number>(),
    uploads: 0,
    uploadError: null as { status: number; code: string } | null,
    lastForm: {} as Record<string, string>,
    previews: [] as Record<string, string>[],
    previewError: null as string | null,
    preview: (_form: Record<string, string>): unknown => null,
    transactions: [] as Row[],
    pageSize: 50,
    refreshStatus: null as number | null,
    analyticsSummary: null as Record<string, unknown> | null,
    analyticsTrends: null as Record<string, unknown> | null,
    analyticsQueries: [] as URLSearchParams[],
    notifications: [] as { id: string; read: boolean; [key: string]: unknown }[],
    transactionQueries: [] as URLSearchParams[],
    convertTransaction: null as ((row: Row, currency: string) => unknown) | null,
    convertWallet: null as ((row: Row, currency: string) => unknown) | null,
    hasRefreshCookie: false,
    takenEmail: "taken@example.com",
    accountDeleted: false,
    down: false,
    malformedMe: false,
    holdUpdates: null as Promise<void> | null,

    get validToken(): string {
      return `token-${issued}`;
    },

    expireAccessToken(): void {
      validTokens.clear();
    },

    aiConsentPending(): void {
      user = { ...user, ai_suggestions: false, ai_suggestions_answered: false };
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

      let form: Record<string, string> | undefined;

      if (init.body instanceof FormData) {
        form = Object.fromEntries(
          [...init.body.entries()].map(([key, value]) => [
            key,
            typeof value === "string" ? value : `file:${value.name}`,
          ]),
        );

        state.lastForm = {
          ...form,
          file_name:
            [...init.body.values()].find((value): value is File => typeof value !== "string")
              ?.name ?? "",
        };
      }

      requests.push({
        method,
        path: input,
        headers,
        body,
        ...(form ? { form } : {}),
        credentials: init.credentials,
      });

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

          if (state.registerNeedsCode) {
            if (payload.code === undefined) return json(202, { status: "code_sent" });

            if (payload.code !== MAILED_CODE) return invalidCode();
          } else if (registered || payload.email === testUser.email) {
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

        case "GET /api/v1/auth/password-reset": {
          return json(200, { available: state.mailAvailable });
        }

        case "POST /api/v1/auth/password-reset": {
          return new Response(null, { status: 202 });
        }

        case "POST /api/v1/auth/password-reset/confirm": {
          return payload.code === MAILED_CODE ? new Response(null, { status: 204 }) : invalidCode();
        }

        case "POST /api/v1/users/me/email/verification": {
          return new Response(null, { status: 202 });
        }

        case "POST /api/v1/users/me/email/verification/confirm": {
          if (!authorized()) return error(401, "unauthorized", "Invalid or expired access token");

          if (payload.code !== MAILED_CODE) return invalidCode();

          state.unverified = false;
          user = {
            ...user,
            email: user.pending_email ?? user.email,
            pending_email: null,
            email_verified: true,
          };

          return json(200, user);
        }

        case "DELETE /api/v1/users/me/email/pending": {
          if (!authorized()) return error(401, "unauthorized", "Invalid or expired access token");

          user = { ...user, pending_email: null };

          return json(200, user);
        }

        case "POST /api/v1/auth/login": {
          if (payload.email !== user.email || payload.password !== PASSWORD) {
            return error(401, "invalid_credentials", "Invalid email or password");
          }

          return json(200, {
            user,
            tokens: issueTokens(),
            account_restored: state.accountRestored,
          });
        }

        case "POST /api/v1/auth/refresh": {
          await tick();

          if (state.refreshStatus) {
            const answer = error(state.refreshStatus, "rate_limited", "Try later");

            answer.headers.set("retry-after", "1");

            return answer;
          }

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

          const current = { ...user, email_verified: !state.unverified };

          return json(200, state.malformedMe ? { id: 1 } : current);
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

          const rawName = (payload as Record<string, unknown>)["name"];

          if (typeof rawName === "string" && (rawName.trim() === "" || rawName.length > 100)) {
            return error(400, "validation_error", "Request validation failed", [
              { path: "body.name", message: "Too long or empty" },
            ]);
          }

          user = {
            ...user,
            base_currency: payload.base_currency ?? user.base_currency,
            timezone: payload.timezone ?? user.timezone,
            name: rawName === undefined ? user.name : (rawName as string | null),
            ...((payload as Record<string, unknown>)["ai_suggestions"] === undefined
              ? {}
              : {
                  ai_suggestions: Boolean((payload as Record<string, unknown>)["ai_suggestions"]),
                  ai_suggestions_answered: true,
                }),
          };

          return json(200, user);
        }

        case "POST /api/v1/users/me/email": {
          if (!authorized()) return error(401, "unauthorized", "Invalid or expired access token");

          if (payload.current_password !== PASSWORD) {
            return error(403, "invalid_password", "The current password is not correct");
          }

          if (!payload.email?.includes("@")) {
            return error(400, "validation_error", "Request validation failed", [
              { path: "body.email", message: "Must be a valid email address" },
            ]);
          }

          if (payload.email === state.takenEmail) {
            return error(409, "email_taken", "An account with this email already exists");
          }

          user = state.emailNeedsConfirmation
            ? { ...user, pending_email: payload.email }
            : { ...user, email: payload.email };

          return json(200, user);
        }

        case "POST /api/v1/auth/change-password": {
          if (!authorized()) return error(401, "unauthorized", "Invalid or expired access token");

          if (payload.current_password !== PASSWORD) {
            return error(403, "invalid_password", "The current password is not correct");
          }

          validTokens.clear();

          return json(200, { tokens: issueTokens() });
        }

        case "POST /api/v1/auth/logout-all": {
          if (!authorized()) return error(401, "unauthorized", "Invalid or expired access token");

          state.hasRefreshCookie = false;
          validTokens.clear();

          return new Response(null, { status: 204 });
        }

        case "GET /api/v1/users/me/export": {
          if (!authorized()) return error(401, "unauthorized", "Invalid or expired access token");

          return json(200, { format_version: 1, user, wallets: [], transactions: [] });
        }

        case "DELETE /api/v1/users/me": {
          if (!authorized()) return error(401, "unauthorized", "Invalid or expired access token");

          if (payload.current_password !== PASSWORD) {
            return error(403, "invalid_password", "The current password is not correct");
          }

          state.hasRefreshCookie = false;
          state.accountDeleted = true;
          validTokens.clear();

          return new Response(null, { status: 204 });
        }

        case "GET /api/v1/currencies":
          return json(200, { currencies: testCurrencies });

        default: {
          const url = new URL(input, "http://test");

          if (
            !/^\/api\/v1\/(wallets|categories|transactions|analytics|imports|integrations|merchant-rules|notifications)\b/.test(
              url.pathname,
            )
          ) {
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
