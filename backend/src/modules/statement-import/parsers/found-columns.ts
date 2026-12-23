import type { Cell } from "../types.js";
import { cellText } from "../values.js";

/** The web app shows what follows this marker to the user, so keep the two in step. */
export function foundColumns(header: readonly Cell[] | undefined): string {
  const names = (header ?? []).map((cell) => cellText(cell).trim().slice(0, 40)).filter(Boolean);

  return `Found columns: ${names.slice(0, 20).join(" | ") || "none"}`;
}
