import { z } from "zod";
import { AppError } from "../../shared/errors/app-error.js";

/** Position of the last row of a page in the (occurred_at, id) ordering. */
export interface Cursor {
  occurredAt: string;
  id: string;
}

const cursorSchema = z.tuple([z.iso.datetime(), z.uuid()]);

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify([cursor.occurredAt, cursor.id])).toString("base64url");
}

export function decodeCursor(value: string): Cursor {
  try {
    const [occurredAt, id] = cursorSchema.parse(
      JSON.parse(Buffer.from(value, "base64url").toString("utf8")),
    );

    return { occurredAt, id };
  } catch {
    throw new AppError(400, "invalid_cursor", "The cursor is not valid");
  }
}
