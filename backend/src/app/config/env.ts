import { z } from "zod";

import { parseTokenKeys } from "../../modules/bank-integrations/monobank/token-cipher.js";
import type { DocsConfig } from "../docs.js";

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const isTokenKeys = (text: string) => {
  try {
    return parseTokenKeys(text).size > 0;
  } catch {
    return false;
  }
};

// Placeholders that have stood in examples, documentation or tests: public, so no secret at all.
const EXAMPLE_SECRET = /replace[_-]?me|change[_-]?me|your[_-]secret|example|test-secret/i;

/** Mail is sent as soon as there is a key, unless the mode says otherwise. */
const mailMode = (env: { MAIL_MODE?: MailConfig["mode"] | undefined; RESEND_API_KEY?: unknown }) =>
  env.MAIL_MODE ?? (env.RESEND_API_KEY ? "resend" : "disabled");

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    HOST: z.string().min(1).default("127.0.0.1"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    REDIS_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url({ protocol: /^rediss?$/ }).optional(),
    ),
    JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    REFRESH_COOKIE_SECURE: z.stringbool().default(true),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
    AUTH_REFRESH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),
    AUTH_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
    USER_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
    USER_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
    MONOBANK_MODE: optional(z.enum(["disabled", "fake", "live"])),
    MONOBANK_TOKEN_KEYS: optional(
      z.string().refine(isTokenKeys, "Expected version:base64 pairs with 32-byte keys"),
    ),
    LLM_MODE: optional(z.enum(["disabled", "fake", "gemini"])),
    GEMINI_API_KEY: optional(z.string().min(1)),
    GEMINI_MODEL: optional(z.string().regex(/^[a-z0-9.-]+$/)),
    MAIL_MODE: optional(z.enum(["disabled", "fake", "resend"])),
    RESEND_API_KEY: optional(z.string().min(1)),
    MAIL_FROM: optional(z.string().min(3).max(320)),
    APP_BASE_URL: optional(z.url({ protocol: /^https?$/ })),
    PUBLIC_BASE_URL: optional(z.url({ protocol: /^https$/ })),
    DOCS_MODE: optional(z.enum(["off", "protected", "open"])),
    DOCS_USERNAME: optional(z.string().min(3).max(64)),
    DOCS_PASSWORD: optional(z.string().min(16, "DOCS_PASSWORD must be at least 16 characters")),
    TRUST_PROXY: optional(z.stringbool()),
    LOG_LEVEL: optional(z.enum(["fatal", "error", "warn", "info", "debug", "trace"])),
    ALERT_WEBHOOK_URL: optional(z.url({ protocol: /^https?$/ })),
  })
  .refine((env) => env.NODE_ENV !== "production" || !EXAMPLE_SECRET.test(env.JWT_ACCESS_SECRET), {
    path: ["JWT_ACCESS_SECRET"],
    message: "This is a placeholder from an example or a test; generate a random secret",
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
  .refine((env) => env.NODE_ENV !== "production" || env.MAIL_MODE !== "fake", {
    path: ["MAIL_MODE"],
    message: "The fake mailer cannot be used in production",
  })
  .refine((env) => env.MAIL_MODE !== "resend" || env.RESEND_API_KEY !== undefined, {
    path: ["RESEND_API_KEY"],
    message: "Required when MAIL_MODE is resend",
  })
  .refine((env) => mailMode(env) !== "resend" || env.APP_BASE_URL !== undefined, {
    path: ["APP_BASE_URL"],
    message: "Required to send mail: the letters link to the web app",
  })
  .refine(
    (env) =>
      env.NODE_ENV !== "production" ||
      env.APP_BASE_URL === undefined ||
      /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$))/.test(env.APP_BASE_URL),
    { path: ["APP_BASE_URL"], message: "Use https; plain http only for localhost" },
  )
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
  mail: MailConfig;
  docs: DocsConfig;
  logLevel: string;
  trustProxy: boolean;
  alertWebhookUrl: string | undefined;
}

export interface MailConfig {
  mode: "disabled" | "fake" | "resend";
  apiKey: string | undefined;
  from: string;
  appBaseUrl: string;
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
  /** `refreshMax`: every open tab renews its session, so this route gets more room than login. */
  rateLimit: { max: number; refreshMax?: number; windowSeconds: number } | false;
  /** All authenticated requests of one account; absent or false means no limit. */
  userRateLimit?: { max: number; windowSeconds: number } | false;
}

function resolveDocs(env: Env): DocsConfig {
  const mode = env.DOCS_MODE ?? (env.NODE_ENV === "production" ? "off" : "open");

  if (mode === "protected" && env.DOCS_USERNAME && env.DOCS_PASSWORD) {
    return { mode, username: env.DOCS_USERNAME, password: env.DOCS_PASSWORD };
  }

  return { mode: mode === "protected" ? "off" : mode };
}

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
    mail: {
      mode: mailMode(env),
      apiKey: env.RESEND_API_KEY,
      from: env.MAIL_FROM ?? "onboarding@resend.dev",
      appBaseUrl: (env.APP_BASE_URL ?? "http://localhost:5173").replace(/\/+$/, ""),
    },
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
        refreshMax: env.AUTH_REFRESH_RATE_LIMIT_MAX,
        windowSeconds: env.AUTH_RATE_LIMIT_WINDOW_SECONDS,
      },
      userRateLimit: {
        max: env.USER_RATE_LIMIT_MAX,
        windowSeconds: env.USER_RATE_LIMIT_WINDOW_SECONDS,
      },
    },
  };
}
