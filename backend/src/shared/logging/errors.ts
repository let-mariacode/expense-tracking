/**
 * Errors that are safe to write to logs and alerts.
 *
 * Database errors carry the failed SQL, its parameters (which can hold a
 * password hash, a token or an e-mail address) and PostgreSQL's `detail`
 * line (which quotes the conflicting value). None of that may reach a log, so
 * only a short list of fields is copied and the parameters are cut out of the
 * message and the stack.
 */

const MAX_MESSAGE_LENGTH = 500;

const MAX_CAUSE_DEPTH = 3;

/** Drizzle appends "\nparams: ..." to the message of a failed query. */
const PARAMS_IN_TEXT = /\nparams:.*?(?=\n\s+at |$)/gs;

export function safeErrorText(text: string, max = MAX_MESSAGE_LENGTH): string {
  const cleaned = text.replaceAll(PARAMS_IN_TEXT, "");

  return cleaned.length > max ? `${cleaned.slice(0, max)}…` : cleaned;
}

export interface SafeError {
  type: string;
  message: string;
  stack?: string;
  code?: string | number;
  constraint?: string;
  statusCode?: number;
  cause?: SafeError;
}

export function serializeError(err: unknown, depth = 0): SafeError {
  if (!(err instanceof Error)) return { type: "NonError", message: safeErrorText(String(err)) };

  const fields = err as Error & {
    code?: unknown;
    constraint?: unknown;
    statusCode?: unknown;
    cause?: unknown;
  };

  return {
    type: err.name,
    message: safeErrorText(err.message),
    ...(err.stack ? { stack: safeErrorText(err.stack, 4000) } : {}),
    ...(typeof fields.code === "string" || typeof fields.code === "number"
      ? { code: fields.code }
      : {}),
    ...(typeof fields.constraint === "string" ? { constraint: fields.constraint } : {}),
    ...(typeof fields.statusCode === "number" ? { statusCode: fields.statusCode } : {}),
    ...(fields.cause !== undefined && depth < MAX_CAUSE_DEPTH
      ? { cause: serializeError(fields.cause, depth + 1) }
      : {}),
  };
}
