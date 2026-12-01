/** An error whose code and message are safe to show to API clients. */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: { path: string; message: string }[],
  ) {
    super(message);

    this.name = "AppError";
  }
}

export const unauthorized = (message = "Authentication required") =>
  new AppError(401, "unauthorized", message);

export const notFound = (code: string, message: string) => new AppError(404, code, message);

/** A rule that needs stored data (for example the wallet currency) failed for one body field. */
export const invalidField = (field: string, message: string) =>
  new AppError(400, "validation_error", "Request validation failed", [
    { path: `body.${field}`, message },
  ]);
