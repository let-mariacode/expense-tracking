import { pino, type Logger } from "pino";
import { serializeError } from "../shared/logging/errors.js";

/**
 * Paths that must never reach the logs: bearer tokens, cookies (the refresh
 * token) and anything that looks like a credential. See CLAUDE.md, Security
 * and docs/phase-8-hardening.md.
 */
export const LOG_REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  "*.password",
  "*.current_password",
  "*.new_password",
  "*.token",
  "*.accessToken",
  "*.refreshToken",
  "*.apiKey",
  "*.secret",
];

/** The webhook secret is part of the URL path, so it is masked there. */
const WEBHOOK_SECRET_IN_URL = /(\/webhooks\/[^/?#]+\/)[^/?#]+/;

export function maskSecretsInUrl(url: string): string {
  return url.replace(WEBHOOK_SECRET_IN_URL, "$1[redacted]");
}

interface LoggedRequest {
  method?: string;
  url?: string;
  host?: string;
  ip?: string;
  socket?: { remotePort?: number };
}

interface LoggedReply {
  statusCode?: number;
}

/** What a request log line may contain: no headers, no body, no query values of secrets. */
function serializeRequest(request: LoggedRequest) {
  return {
    method: request.method,
    url: request.url === undefined ? undefined : maskSecretsInUrl(request.url),
    host: request.host,
    remoteAddress: request.ip,
    remotePort: request.socket?.remotePort,
  };
}

/** One logger setup for the API server and the worker. */
export function createLogger(options: {
  name: string;
  level?: string;
  destination?: pino.DestinationStream;
}): Logger {
  return pino(
    {
      name: options.name,
      level: options.level ?? "info",
      redact: { paths: LOG_REDACT_PATHS, censor: "[redacted]" },
      serializers: {
        req: serializeRequest,
        res: (reply: LoggedReply) => ({ statusCode: reply.statusCode }),
        err: serializeError,
      },
    },
    options.destination,
  );
}
