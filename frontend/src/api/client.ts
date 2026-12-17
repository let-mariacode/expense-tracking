import { z } from "zod";
import {
  accountExportSchema,
  analyticsSummarySchema,
  analyticsTrendsSchema,
  authResponseSchema,
  categoryListSchema,
  categorySchema,
  currenciesResponseSchema,
  errorResponseSchema,
  importDetailSchema,
  importListSchema,
  importRowsSchema,
  monobankStatusSchema,
  importSchema,
  refreshResponseSchema,
  transactionPageSchema,
  merchantRuleListSchema,
  reclassifiedSchema,
  ruleCreatedSchema,
  transactionSchema,
  transferResponseSchema,
  userSchema,
  walletListSchema,
  walletSchema,
  type AnalyticsParams,
  type Category,
  type CategoryKind,
  type Currency,
  type ErrorDetail,
  type BankFormat,
  type GenericMappingInput,
  type ImportRowStatus,
  type SplitInput,
  type TransactionFilters,
  type TransactionInput,
  type TrendInterval,
  type User,
  type Wallet,
  type WalletType,
} from "./schemas.ts";

/** An API failure with the backend's error code, or a client-side code. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: readonly ErrorDetail[] = [],
  ) {
    super(message);

    this.name = "ApiError";
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

interface LockManagerLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

export interface ApiClientOptions {
  fetch?: FetchLike;
  /** Cross-tab lock for refreshes; defaults to navigator.locks where available. */
  locks?: LockManagerLike | null;
}

interface RequestOptions<T> {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  schema: z.ZodType<T>;
  /** Send the access token and refresh it once on 401. Default true. */
  auth?: boolean;
}

const REFRESH_LOCK = "expense-tracking:auth-refresh";

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

async function toApiError(response: Response): Promise<ApiError> {
  const parsed = errorResponseSchema.safeParse(await readJson(response));

  if (parsed.success) {
    const { code, message, details } = parsed.data.error;

    return new ApiError(response.status, code, message, details ?? []);
  }

  return new ApiError(response.status, "http_error", `Request failed (${response.status})`);
}

/** Responses with no body (204) are validated as undefined. */
const noContent = z.undefined();

const resource = (collection: string, id: string) =>
  `/api/v1/${collection}/${encodeURIComponent(id)}`;

function analyticsQuery(params: AnalyticsParams, extra: Record<string, string> = {}): string {
  return new URLSearchParams({
    from: params.from,
    to: params.to,
    display_currency: params.display_currency,
    exclude_transfers: String(params.exclude_transfers),
    ...extra,
  }).toString();
}

async function parseBody<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await readJson(response));

  if (!parsed.success) {
    throw new ApiError(response.status, "invalid_response", "Unexpected response from the server");
  }

  return parsed.data;
}

/**
 * HTTP client for the backend (same origin, through the Vite proxy in
 * development). See docs/phase-0-foundations.md, Frontend API client.
 *
 * - The access token lives only in this closure: never in localStorage,
 *   sessionStorage or a cookie readable by scripts. A page reload loses it,
 *   and `refresh()` gets a new one from the HttpOnly refresh cookie.
 * - Refresh and logout send no body and no Content-Type header (the backend
 *   rejects an empty JSON body).
 * - Only one refresh runs at a time: in this tab through a shared promise,
 *   across tabs through the Web Locks API. Two refreshes with the same cookie
 *   would look like token reuse to the backend and end the session.
 */
export function createApiClient(options: ApiClientOptions = {}) {
  const doFetch: FetchLike = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const locks: LockManagerLike | null =
    options.locks === undefined
      ? ((globalThis.navigator as { locks?: LockManagerLike } | undefined)?.locks ?? null)
      : options.locks;

  let accessToken: string | null = null;
  let refreshing: Promise<"renewed" | "denied" | "unavailable"> | null = null;
  const sessionEndedListeners = new Set<() => void>();

  async function send(path: string, init: RequestInit): Promise<Response> {
    try {
      return await doFetch(path, { credentials: "same-origin", ...init });
    } catch {
      throw new ApiError(0, "network_error", "Cannot reach the server. Check your connection.");
    }
  }

  function endSession(): void {
    const hadSession = accessToken !== null;

    accessToken = null;

    if (hadSession) for (const listener of sessionEndedListeners) listener();
  }

  /** "unavailable": the server is limiting or failing, which does not mean the session is over. */
  type RefreshOutcome = "renewed" | "denied" | "unavailable";

  let lastRefreshFailure: Response | null = null;

  async function refreshOnce(): Promise<RefreshOutcome> {
    const response = await send("/api/v1/auth/refresh", { method: "POST" });

    if (response.status === 429 || response.status >= 500) {
      lastRefreshFailure = response;

      return "unavailable";
    }

    if (!response.ok) return "denied";

    const parsed = refreshResponseSchema.safeParse(await readJson(response));

    if (!parsed.success) return "denied";

    accessToken = parsed.data.tokens.access_token;

    return "renewed";
  }

  /**
   * Gets a new access token from the refresh cookie. Resolves to false when
   * there is no valid session (or the server cannot be reached); never throws.
   */
  function refreshWithOutcome(): Promise<RefreshOutcome> {
    refreshing ??= (async () => {
      try {
        return await (locks ? locks.request(REFRESH_LOCK, refreshOnce) : refreshOnce());
      } catch {
        return "unavailable" as const;
      } finally {
        refreshing = null;
      }
    })();

    return refreshing;
  }

  async function refresh(): Promise<boolean> {
    return (await refreshWithOutcome()) === "renewed";
  }

  async function request<T>(path: string, opts: RequestOptions<T>): Promise<T> {
    const useAuth = opts.auth ?? true;

    const call = (token: string | null) => {
      const headers: Record<string, string> = { accept: "application/json" };

      if (useAuth && token) headers.authorization = `Bearer ${token}`;
      // A form (file upload) is sent as it is: the browser sets the multipart content type and boundary.
      const isForm = opts.body instanceof FormData;

      if (opts.body !== undefined && !isForm) headers["content-type"] = "application/json";

      return send(path, {
        method: opts.method ?? "GET",
        headers,
        ...(opts.body === undefined
          ? {}
          : { body: isForm ? (opts.body as FormData) : JSON.stringify(opts.body) }),
      });
    };

    const tokenUsed = accessToken;
    let response = await call(tokenUsed);

    if (response.status === 401 && useAuth) {
      // Another request may already have refreshed while this one was in flight.
      const outcome =
        accessToken !== null && accessToken !== tokenUsed ? "renewed" : await refreshWithOutcome();

      // A rate limit or an outage on the refresh call is not a logout: keep the session and report the failure.
      if (outcome === "unavailable") throw await toApiError(lastRefreshFailure ?? response);

      if (outcome === "denied") {
        endSession();
        throw await toApiError(response);
      }

      response = await call(accessToken);

      if (response.status === 401) endSession();
    }

    if (!response.ok) throw await toApiError(response);

    return parseBody(response, opts.schema);
  }

  async function authenticate(path: string, body: unknown): Promise<User> {
    const result = await request(path, {
      method: "POST",
      body,
      schema: authResponseSchema,
      auth: false,
    });

    accessToken = result.tokens.access_token;

    return result.user;
  }

  return {
    isAuthenticated: () => accessToken !== null,

    refresh,

    /** Called when a session that existed ends without logout (refresh failed). */
    onSessionEnded(listener: () => void): () => void {
      sessionEndedListeners.add(listener);

      return () => sessionEndedListeners.delete(listener);
    },

    register: (input: { email: string; password: string; base_currency: string }) =>
      authenticate("/api/v1/auth/register", input),

    login: (input: { email: string; password: string }) =>
      authenticate("/api/v1/auth/login", input),

    /** Revokes the session on the server; the local token is dropped even if that fails. */
    async logout(): Promise<void> {
      accessToken = null;

      try {
        await send("/api/v1/auth/logout", { method: "POST" });
      } catch {
        // The cookie is HttpOnly; if the server is unreachable it expires on its own.
      }
    },

    getMe: () => request("/api/v1/users/me", { schema: userSchema }),

    updateMe: (changes: { base_currency?: string; timezone?: string; name?: string | null }) =>
      request("/api/v1/users/me", { method: "PATCH", body: changes, schema: userSchema }),

    /** Needs the current password. There is no verification mail yet; sessions stay signed in. */
    changeEmail: (input: { email: string; current_password: string }) =>
      request("/api/v1/users/me/email", { method: "POST", body: input, schema: userSchema }),

    /**
     * Ends every other session and starts a new one here: the refresh cookie is
     * replaced by the server and the new access token is kept.
     */
    async changePassword(input: { current_password: string; new_password: string }): Promise<void> {
      const result = await request("/api/v1/auth/change-password", {
        method: "POST",
        body: input,
        schema: refreshResponseSchema,
      });

      accessToken = result.tokens.access_token;
    },

    /** Revokes every session of the user, this one included. */
    async logoutEverywhere(): Promise<void> {
      await request("/api/v1/auth/logout-all", { method: "POST", schema: noContent });

      accessToken = null;
    },

    /** All of the user's data as one JSON document. */
    exportData: () => request("/api/v1/users/me/export", { schema: accountExportSchema }),

    /** Needs the current password. Permanent. */
    async deleteAccount(input: { current_password: string }): Promise<void> {
      await request("/api/v1/users/me", { method: "DELETE", body: input, schema: noContent });

      accessToken = null;
    },

    async getCurrencies(): Promise<Currency[]> {
      const result = await request("/api/v1/currencies", {
        schema: currenciesResponseSchema,
        auth: false,
      });

      return result.currencies;
    },

    /** Every wallet, archived ones included: their transactions still need names. */
    async getWallets(displayCurrency?: string): Promise<Wallet[]> {
      const currency = displayCurrency ? `&display_currency=${displayCurrency}` : "";

      const result = await request(`/api/v1/wallets?include_archived=true${currency}`, {
        schema: walletListSchema,
      });

      return result.wallets;
    },

    createWallet: (body: {
      name: string;
      type: WalletType;
      currency: string;
      initial_balance: string;
    }) => request("/api/v1/wallets", { method: "POST", body, schema: walletSchema }),

    updateWallet: (
      id: string,
      body: { name?: string; type?: WalletType; initial_balance?: string; archived?: boolean },
    ) => request(resource("wallets", id), { method: "PATCH", body, schema: walletSchema }),

    async getCategories(): Promise<Category[]> {
      const result = await request("/api/v1/categories", { schema: categoryListSchema });

      return result.categories;
    },

    createCategory: (body: { name: string; kind: CategoryKind }) =>
      request("/api/v1/categories", { method: "POST", body, schema: categorySchema }),

    renameCategory: (id: string, name: string) =>
      request(resource("categories", id), {
        method: "PATCH",
        body: { name },
        schema: categorySchema,
      }),

    deleteCategory: (id: string) =>
      request(resource("categories", id), { method: "DELETE", schema: noContent }),

    getTransactions(filters: TransactionFilters, cursor: string | null) {
      const query = new URLSearchParams(
        Object.entries({ ...filters, cursor: cursor ?? undefined }).filter(
          (entry): entry is [string, string] => Boolean(entry[1]),
        ),
      ).toString();

      return request(`/api/v1/transactions${query ? `?${query}` : ""}`, {
        schema: transactionPageSchema,
      });
    },

    createTransaction: (body: TransactionInput) =>
      request("/api/v1/transactions/quick", { method: "POST", body, schema: transactionSchema }),

    updateTransaction: (id: string, body: Partial<TransactionInput>) =>
      request(resource("transactions", id), { method: "PATCH", body, schema: transactionSchema }),

    deleteTransaction: (id: string) =>
      request(resource("transactions", id), { method: "DELETE", schema: noContent }),

    getMerchantRules: async () =>
      (await request("/api/v1/merchant-rules", { schema: merchantRuleListSchema })).rules,

    deleteMerchantRule: (id: string) =>
      request(resource("merchant-rules", id), { method: "DELETE", schema: noContent }),

    /** "Always use this transaction's category for its merchant". */
    createMerchantRule: (transactionId: string) =>
      request(`${resource("transactions", transactionId)}/merchant-rule`, {
        method: "PUT",
        schema: ruleCreatedSchema,
      }),

    /** A rule typed in by the user: a merchant name and the category it always gets. */
    createMerchantRuleByName: (merchant: string, categoryId: string) =>
      request("/api/v1/merchant-rules", {
        method: "POST",
        body: { merchant, category_id: categoryId },
        schema: ruleCreatedSchema,
      }),

    reclassifyTransaction: (id: string) =>
      request(`${resource("transactions", id)}/reclassify`, {
        method: "POST",
        schema: transactionSchema,
      }),

    reclassifyAll: () =>
      request("/api/v1/transactions/reclassify", {
        method: "POST",
        body: {},
        schema: reclassifiedSchema,
      }),

    /** Divides a purchase into parts, or replaces its parts; they must add up to the amount. */
    replaceSplits: (id: string, splits: readonly SplitInput[]) =>
      request(`${resource("transactions", id)}/splits`, {
        method: "PUT",
        body: { splits },
        schema: transactionSchema,
      }),

    /** The purchase counts as one again. */
    removeSplits: (id: string) =>
      request(`${resource("transactions", id)}/splits`, { method: "DELETE", schema: noContent }),

    /** Marks two of the user's transactions as the two sides of an internal transfer. */
    markTransfer: (id: string, counterpartId: string) =>
      request(`${resource("transactions", id)}/transfer`, {
        method: "PUT",
        body: { transfer_transaction_id: counterpartId },
        schema: transferResponseSchema,
      }),

    unmarkTransfer: (id: string) =>
      request(`${resource("transactions", id)}/transfer`, {
        method: "DELETE",
        schema: transferResponseSchema,
      }),

    /**
     * Uploads a statement. The answer is the import in the "pending" state: the
     * file is parsed in the background, poll `getImport` for the result.
     */
    uploadStatement(input: {
      walletId: string;
      format: BankFormat;
      file: File;
      mapping?: GenericMappingInput;
    }) {
      const form = new FormData();

      form.append("wallet_id", input.walletId);
      form.append("bank_format", input.format);

      if (input.mapping) form.append("mapping", JSON.stringify(input.mapping));

      // The file goes last: the server reads the fields first.
      form.append("file", input.file, input.file.name);

      return request("/api/v1/transactions/import", {
        method: "POST",
        body: form,
        schema: importSchema,
      });
    },

    async getImports() {
      const result = await request("/api/v1/imports?limit=10", { schema: importListSchema });

      return result.imports;
    },

    getImport: (id: string) => request(resource("imports", id), { schema: importDetailSchema }),

    getImportRows(id: string, status: ImportRowStatus, after: number | null) {
      const query = new URLSearchParams({
        status,
        ...(after === null ? {} : { after: String(after) }),
      });

      return request(`${resource("imports", id)}/rows?${query}`, { schema: importRowsSchema });
    },

    getMonobank: () => request("/api/v1/integrations/monobank", { schema: monobankStatusSchema }),

    connectMonobank: (token: string, historyMonths: number) =>
      request("/api/v1/integrations/monobank", {
        method: "POST",
        body: { token, history_months: historyMonths },
        schema: monobankStatusSchema,
      }),

    syncMonobank: (historyMonths: number) =>
      request("/api/v1/integrations/monobank/sync", {
        method: "POST",
        body: { history_months: historyMonths },
        schema: monobankStatusSchema,
      }),

    disconnectMonobank: () =>
      request("/api/v1/integrations/monobank", { method: "DELETE", schema: noContent }),

    getAnalyticsSummary: (params: AnalyticsParams) =>
      request(`/api/v1/analytics/summary?${analyticsQuery(params)}`, {
        schema: analyticsSummarySchema,
      }),

    getAnalyticsTrends: (params: AnalyticsParams, interval: TrendInterval) =>
      request(`/api/v1/analytics/trends?${analyticsQuery(params, { interval })}`, {
        schema: analyticsTrendsSchema,
      }),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
