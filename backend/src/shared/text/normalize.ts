/**
 * Canonical form of free text for searching and uniqueness: Unicode NFC,
 * whitespace runs collapsed to one space, trimmed, lowercased. The original
 * text is always stored next to it, unchanged.
 */
export function normalizeText(value: string): string {
  return value.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
}
