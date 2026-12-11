import { z } from "zod";
import type { DocsConfig } from "../docs.js";
import { parseTokenKeys } from "../../modules/bank-integrations/monobank/token-cipher.js";

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const isTokenKeys = (text: string) => {
  try {
    return parseTokenKeys(text).size > 0;
  } catch {
    return false;
  }
};

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    HOST: z.string().min(1).default("127.0.0.1"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    // Optional in development and tests (the auth rate limit then uses process
    // memory); required in production and by the worker. See docs/phase-0-foundations.md.
    REDIS_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url({ protocol: /^rediss?$/ }).optional(),
    ),
    JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    // Set to false only for local HTTP in browsers that reject Secure cookies on localhost.
    REFRESH_COOKIE_SECURE: z.stringbool().default(true),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
    AUTH_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
    // See docs/phase-5-monobank.md. "fake" never calls the bank.
    MONOBANK_MODE: optional(z.enum(["disabled", "fake", "live"])),
    // "1:<base64 of 32 bytes>[,2:...]". Without it the integration is off.
    MONOBANK_TOKEN_KEYS: optional(
      z.string().refine(isTokenKeys, "Expected version:base64 pairs with 32-byte keys"),
    ),
    // See docs/phase-6-categorization.md. Without a key the model layer is off.
    LLM_MODE: optional(z.enum(["disabled", "fake", "gemini"])),
    GEMINI_API_KEY: optional(z.string().min(1)),
    GEMINI_MODEL: optional(z.string().regex(/^[a-z0-9.-]+$/)),
    // Public HTTPS address of this API, for webhooks.
    PUBLIC_BASE_URL: optional(z.url({ protocol: /^https$/ })),
    // See docs/phase-8-hardening.md. Production default: the documentation is off.
    DOCS_MODE: optional(z.enum(["off", "protected", "open"])),
    DOCS_USERNAME: optional(z.string().min(3).max(64)),
    DOCS_PASSWORD: optional(z.string().min(16, "DOCS_PASSWORD must be at least 16 characters")),
    // True behind a reverse proxy (nginx in the frontend image): the client address, which the
    // rate limits key on, is then read from X-Forwarded-For instead of the proxy's own.
    TRUST_PROXY: optional(z.stringbool()),
    LOG_LEVEL: optional(z.enum(["fatal", "error", "warn", "info", "debug", "trace"])),
    // A URL that receives a JSON POST when a background job has failed for good.
    ALERT_WEBHOOK_URL: optional(z.url({ protocol: /^https?$/ })),
  })
  .refine((env) => env.NODE_ENV !== "production" || env.MONOBANK_MODE !== "fake", {
    path: ["MONOBANK_MODE"],
    message: "The fake bank cannot be used in production",
  })
  .refine((env) => env.NODE_ENV !== "production" || env.LLM_MODE !== "fake", {
    path: ["LLM_MODE"],
    message: "The fake classifier cannot be used in production",
  })
  .refine((env) => env.LLM_MODE !== "gemini" || env.GEMINI_API_KEY !== undefined, {
    path: ["GEMINI_API_KEY"],
    message: "Required when LLM_MODE is gemini",
  })
  .refine((env) => env.NODE_ENV !== "production" || env.DOCS_MODE !== "open", {
    path: ["DOCS_MODE"],
    message: "Open API documentation cannot be used in production; use protected or off",
  })
  .refine(
    (env) =>
      env.DOCS_MODE !== "protected" ||
      (env.DOCS_USERNAME !== undefined && env.DOCS_PASSWORD !== undefined),
    {
      path: ["DOCS_PASSWORD"],
      message: "DOCS_USERNAME and DOCS_PASSWORD are required when DOCS_MODE is protected",
    },
  )
  .refine((env) => env.NODE_ENV !== "production" || env.REDIS_URL !== undefined, {
    path: ["REDIS_URL"],
    message: "REDIS_URL is required in production",
  });

export type Env = z.infer<typeof envSchema>;

export interface AppConfig {
  nodeEnv: Env["NODE_ENV"];
  host: string;
  port: number;
  databaseUrl: string;
  redisUrl: string | undefined;
  auth: AuthConfig;
  monobank: MonobankConfig;
  llm: LlmConfig;
  docs: DocsConfig;
  logLevel: string;
  trustProxy: boolean;
  alertWebhookUrl: string | undefined;
}

export interface LlmConfig {
  mode: "disabled" | "fake" | "gemini";
  apiKey: string | undefined;
  model: string | undefined;
}

export interface MonobankConfig {
  mode: "disabled" | "fake" | "live";
  tokenKeys: string | undefined;
  publicBaseUrl: string | undefined;
}

export interface AuthConfig {
  jwtAccessSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlDays: number;
  refreshCookieSecure: boolean;
  rateLimit: { max: number; windowSeconds: number } | false;
}

function resolveDocs(env: Env): DocsConfig {
  const mode = env.DOCS_MODE ?? (env.NODE_ENV === "production" ? "off" : "open");

  if (mode === "protected" && env.DOCS_USERNAME && env.DOCS_PASSWORD) {
    return { mode, username: env.DOCS_USERNAME, password: env.DOCS_PASSWORD };
  }

  return { mode: mode === "protected" ? "off" : mode };
}

/**
 * Parses and validates environment variables. Throws with a list of the
 * invalid variable names (never their values, which may be secrets).
 */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${problems}`);
  }

  const env = result.data;

  return {
    nodeEnv: env.NODE_ENV,
    host: env.HOST,
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
    monobank: {
      mode: env.MONOBANK_MODE ?? (env.NODE_ENV === "production" ? "disabled" : "fake"),
      tokenKeys: env.MONOBANK_TOKEN_KEYS,
      publicBaseUrl: env.PUBLIC_BASE_URL?.replace(/\/+$/, ""),
    },
    docs: resolveDocs(env),
    logLevel: env.LOG_LEVEL ?? "info",
    trustProxy: env.TRUST_PROXY ?? false,
    alertWebhookUrl: env.ALERT_WEBHOOK_URL,
    llm: {
      mode: env.LLM_MODE ?? (env.GEMINI_API_KEY ? "gemini" : "disabled"),
      apiKey: env.GEMINI_API_KEY,
      model: env.GEMINI_MODEL,
    },
    auth: {
      jwtAccessSecret: env.JWT_ACCESS_SECRET,
      accessTokenTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
      refreshCookieSecure: env.REFRESH_COOKIE_SECURE,
      rateLimit: {
        max: env.AUTH_RATE_LIMIT_MAX,
        windowSeconds: env.AUTH_RATE_LIMIT_WINDOW_SECONDS,
      },
    },
  };
}
