import { type ReactNode } from "react";

import { errorMessageKey, fieldErrorKeys } from "@/lib/api-errors.ts";

export const SEGMENT_ITEM = "h-9 flex-none px-3.5 text-13";

export const SEGMENT = "w-fit";

export function serverErrors(error: unknown) {
  const fields = fieldErrorKeys(error);

  return {
    fieldErrors: fields,
    error: Object.keys(fields).length === 0 && error ? errorMessageKey(error) : undefined,
  };
}

export function SavedNote({ children }: { children: ReactNode }) {
  return <output className="text-13 leading-normal text-muted-foreground">{children}</output>;
}
