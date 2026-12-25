import { z } from "zod";

export const CODE_LENGTH = 6;

export const codeSchema = z
  .string()
  .trim()
  .regex(new RegExp(`^\\d{${CODE_LENGTH}}$`), `Must be ${CODE_LENGTH} digits`);
