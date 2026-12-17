import { pino, type Logger } from "pino";

import { serializeError } from "../shared/logging/errors.js";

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

function serializeRequest(request: LoggedRequest) {
  return {
    method: request.method,
    url: request.url === undefined ? undefined : maskSecretsInUrl(request.url),
    host: request.host,
    remoteAddress: request.ip,
    remotePort: request.socket?.remotePort,
  };
}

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
