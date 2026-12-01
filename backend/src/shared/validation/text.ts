import { z } from "zod";

/** User-entered text. NUL is rejected because PostgreSQL cannot store it. */
export const textSchema = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => !value.includes("\u0000"), "Must not contain NUL characters");

/** A required, trimmed name. */
export const nameSchema = (max: number) => z.string().trim().min(1).pipe(textSchema(max));
