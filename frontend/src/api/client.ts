import { z } from "zod";

import type { MailLanguage } from "../lib/mail-language.ts";

import {
  accountExportSchema,
  analyticsSummarySchema,
  analyticsTrendsSchema,
  topExpensesSchema,
  authResponseSchema,
  categoryListSchema,
  categorySchema,
  currenciesResponseSchema,
  errorResponseSchema,
  importDetailSchema,
  importListSchema,
  importRowsSchema,
  monobankStatusSchema,
  pdfPreviewSchema,
  notificationListSchema,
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
  type TransferInput,
  type TrendInterval,
  type User,
  type Wallet,
  type WalletType,
} from "./schemas.ts";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: readonly ErrorDetail[] = [],
    /** From the Retry-After header, when the server says how long to wait. */
    readonly retryAfterSeconds?: number,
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
  locks?: LockManagerLike | null;
}

interface RequestOptions<T> {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  schema: z.ZodType<T>;
  auth?: boolean;
  headers?: Record<string, string>;
}

const REFRESH_LOCK = "expense-tracking:auth-refresh";

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function retryAfter(response: Response): number | undefined {
  const seconds = Number(response.headers.get("retry-after") ?? "");

  return Number.isInteger(seconds) && seconds > 0 ? seconds : undefined;
}

async function toApiError(response: Response): Promise<ApiError> {
  const parsed = errorResponseSchema.safeParse(await readJson(response));

  if (parsed.success) {
    const { code, message, details } = parsed.data.error;

    return new ApiError(response.status, code, message, details ?? [], retryAfter(response));
  }

  return new ApiError(
    response.status,
    "http_error",
    `Request failed (${response.status})`,
    [],
    retryAfter(response),
  );
}

const noContent = z.undefined();

const passwordResetStateSchema = z.object({ available: z.boolean() });

const codeSentSchema = z.object({ status: z.literal("code_sent") });

const registerResponseSchema = z.union([codeSentSchema, authResponseSchema]);

const loginResponseSchema = authResponseSchema.extend({ account_restored: z.boolean() });

const resource = (collection: string, id: string) =>
  `/api/v1/${collection}/${encodeURIComponent(id)}`;

/** The largest purchases never include transfers, so that query takes no such switch. */
const withTransfers = (params: AnalyticsParams) => ({
  exclude_transfers: String(params.exclude_transfers),
});

function analyticsQuery(params: AnalyticsParams, extra: Record<string, string> = {}): string {
  return new URLSearchParams({
    date_from: params.from,
    date_to: params.to,
    display_currency: params.display_currency,
    ...(params.wallet_id ? { wallet_id: params.wallet_id } : {}),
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

  type RefreshOutcome = "renewed" | "denied" | "unavailable";

  // Why the last renewal could not be done, when the server did not say the session is over.
  let refreshFailure: unknown;

  async function refreshOnce(): Promise<RefreshOutcome> {
    const response = await send("/api/v1/auth/refresh", { method: "POST" });

    if (response.status === 429 || response.status >= 500) {
      refreshFailure = await toApiError(response);

      return "unavailable";
    }

    if (!response.ok) return "denied";

    const parsed = refreshResponseSchema.safeParse(await readJson(response));

    if (!parsed.success) return "denied";

    accessToken = parsed.data.tokens.access_token;

    return "renewed";
  }

  function refreshWithOutcome(): Promise<RefreshOutcome> {
    refreshing ??= (async () => {
      try {
        return await (locks ? locks.request(REFRESH_LOCK, refreshOnce) : refreshOnce());
      } catch (error) {
        refreshFailure = error;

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
      const headers: Record<string, string> = { accept: "application/json", ...opts.headers };

      if (useAuth && token) headers.authorization = `Bearer ${token}`;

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
      const outcome =
        accessToken !== null && accessToken !== tokenUsed ? "renewed" : await refreshWithOutcome();

      if (outcome === "unavailable") throw refreshFailure;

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

  async function open<T extends { tokens: { access_token: string } }>(
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const result = await request(path, { method: "POST", body, schema, auth: false });

    accessToken = result.tokens.access_token;

    return result;
  }

  return {
    isAuthenticated: () => accessToken !== null,

    refresh,

    /** Picks the session up from the cookie. Throws when the server cannot tell whether it holds. */
    async restore(): Promise<void> {
      if ((await refreshWithOutcome()) === "unavailable") throw refreshFailure;
    },

    onSessionEnded(listener: () => void): () => void {
      sessionEndedListeners.add(listener);

      return () => sessionEndedListeners.delete(listener);
    },

    /** Null when a code was sent: call again with it to create the account. */
    async register(input: {
      email: string;
      password: string;
      base_currency: string;
      code?: string;
      language?: MailLanguage;
    }): Promise<User | null> {
      const result = await request("/api/v1/auth/register", {
        method: "POST",
        body: input,
        schema: registerResponseSchema,
        auth: false,
      });

      if ("status" in result) return null;

      accessToken = result.tokens.access_token;

      return result.user;
    },

    async login(input: {
      email: string;
      password: string;
    }): Promise<{ user: User; restored: boolean }> {
      const result = await open("/api/v1/auth/login", input, loginResponseSchema);

      return { user: result.user, restored: result.account_restored };
    },

    getPasswordReset: () =>
      request("/api/v1/auth/password-reset", { schema: passwordResetStateSchema, auth: false }),

    requestPasswordReset: (input: { email: string; language: MailLanguage }) =>
      request("/api/v1/auth/password-reset", {
        method: "POST",
        body: input,
        schema: noContent,
        auth: false,
      }),

    confirmPasswordReset: (input: { email: string; code: string; new_password: string }) =>
      request("/api/v1/auth/password-reset/confirm", {
        method: "POST",
        body: input,
        schema: noContent,
        auth: false,
      }),

    async logout(): Promise<void> {
      accessToken = null;

      try {
        await send("/api/v1/auth/logout", { method: "POST" });
      } catch {}
    },

    getMe: () => request("/api/v1/users/me", { schema: userSchema }),

    updateMe: (changes: {
      base_currency?: string;
      timezone?: string;
      ai_suggestions?: boolean;
      name?: string | null;
    }) => request("/api/v1/users/me", { method: "PATCH", body: changes, schema: userSchema }),

    changeEmail: (input: { email: string; current_password: string; language?: MailLanguage }) =>
      request("/api/v1/users/me/email", { method: "POST", body: input, schema: userSchema }),

    resendVerification: (language: MailLanguage) =>
      request("/api/v1/users/me/email/verification", {
        method: "POST",
        body: { language },
        schema: noContent,
      }),

    confirmEmail: (input: { code: string; language: MailLanguage }) =>
      request("/api/v1/users/me/email/verification/confirm", {
        method: "POST",
        body: input,
        schema: userSchema,
      }),

    cancelEmailChange: () =>
      request("/api/v1/users/me/email/pending", { method: "DELETE", schema: userSchema }),

    async changePassword(input: { current_password: string; new_password: string }): Promise<void> {
      const result = await request("/api/v1/auth/change-password", {
        method: "POST",
        body: input,
        schema: refreshResponseSchema,
      });

      accessToken = result.tokens.access_token;
    },

    async logoutEverywhere(): Promise<void> {
      await request("/api/v1/auth/logout-all", { method: "POST", schema: noContent });

      accessToken = null;
    },

    exportData: () => request("/api/v1/users/me/export", { schema: accountExportSchema }),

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

    createTransfer: (body: TransferInput, idempotencyKey?: string) =>
      request("/api/v1/transactions/transfer", {
        method: "POST",
        body,
        schema: transferResponseSchema,
        ...(idempotencyKey ? { headers: { "idempotency-key": idempotencyKey } } : {}),
      }),

    createTransaction: (body: TransactionInput, idempotencyKey?: string) =>
      request("/api/v1/transactions/quick", {
        method: "POST",
        body,
        schema: transactionSchema,
        ...(idempotencyKey ? { headers: { "idempotency-key": idempotencyKey } } : {}),
      }),

    updateTransaction: (id: string, body: Partial<TransactionInput>) =>
      request(resource("transactions", id), { method: "PATCH", body, schema: transactionSchema }),

    deleteTransaction: (id: string) =>
      request(resource("transactions", id), { method: "DELETE", schema: noContent }),

    restoreTransaction: async (id: string): Promise<void> => {
      await request(`${resource("transactions", id)}/restore`, {
        method: "POST",
        schema: z.looseObject({}),
      });
    },

    getMerchantRules: async () =>
      (await request("/api/v1/merchant-rules", { schema: merchantRuleListSchema })).rules,

    deleteMerchantRule: (id: string) =>
      request(resource("merchant-rules", id), { method: "DELETE", schema: noContent }),

    createMerchantRule: (transactionId: string) =>
      request(`${resource("transactions", transactionId)}/merchant-rule`, {
        method: "PUT",
        schema: ruleCreatedSchema,
      }),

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

    replaceSplits: (id: string, splits: readonly SplitInput[]) =>
      request(`${resource("transactions", id)}/splits`, {
        method: "PUT",
        body: { splits },
        schema: transactionSchema,
      }),

    removeSplits: (id: string) =>
      request(`${resource("transactions", id)}/splits`, { method: "DELETE", schema: noContent }),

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

      form.append("file", input.file, input.file.name);

      return request("/api/v1/transactions/import", {
        method: "POST",
        body: form,
        schema: importSchema,
      });
    },

    previewStatement(input: {
      walletId: string;
      file: File;
      mapping?: GenericMappingInput | undefined;
      headerLine?: number | undefined;
    }) {
      const form = new FormData();

      form.append("wallet_id", input.walletId);

      if (input.mapping) form.append("mapping", JSON.stringify(input.mapping));

      if (input.headerLine) form.append("header_line", String(input.headerLine));

      form.append("file", input.file, input.file.name);

      return request("/api/v1/transactions/import/preview", {
        method: "POST",
        body: form,
        schema: pdfPreviewSchema,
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

    getNotifications: () => request("/api/v1/notifications", { schema: notificationListSchema }),

    markNotificationRead: (id: string) =>
      request(`${resource("notifications", id)}/read`, { method: "POST", schema: noContent }),

    markAllNotificationsRead: () =>
      request("/api/v1/notifications/read-all", { method: "POST", schema: noContent }),

    getAnalyticsSummary: (params: AnalyticsParams) =>
      request(`/api/v1/analytics/summary?${analyticsQuery(params, withTransfers(params))}`, {
        schema: analyticsSummarySchema,
      }),

    getTopExpenses: (params: AnalyticsParams) =>
      request(`/api/v1/analytics/top-expenses?${analyticsQuery(params)}`, {
        schema: topExpensesSchema,
      }),

    getAnalyticsTrends: (params: AnalyticsParams, interval: TrendInterval) =>
      request(
        `/api/v1/analytics/trends?${analyticsQuery(params, { ...withTransfers(params), interval })}`,
        {
          schema: analyticsTrendsSchema,
        },
      ),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
