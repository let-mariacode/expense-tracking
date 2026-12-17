import { z } from "zod";

export const textSchema = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => !value.includes("\u0000"), "Must not contain NUL characters");

export const nameSchema = (max: number) => z.string().trim().min(1).pipe(textSchema(max));
