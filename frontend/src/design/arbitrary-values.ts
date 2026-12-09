/**
 * Finds Tailwind arbitrary values (`w-[13px]`, `text-[#fff]`) in source text.
 * Colours, sizes and radii come from the tokens in src/tokens.css and the
 * Tailwind theme, so a hard-coded one-off value is a design-system leak.
 *
 * Allowed: values that are only a CSS variable (`bg-[var(--card)]`), grid
 * templates (`grid-cols-[1fr_auto]`) and arbitrary *variants* such as
 * `data-[slot=x]:` or `has-[>svg]:`, which are selectors, not values.
 */

const VALUE_UTILITIES = [
  // colour
  "bg",
  "text",
  "border",
  "border-[xylrtb]",
  "ring",
  "ring-offset",
  "outline",
  "fill",
  "stroke",
  "from",
  "via",
  "to",
  "shadow",
  "decoration",
  "accent",
  "caret",
  "divide",
  // size and spacing
  "p[xylrtbse]?",
  "m[xylrtbse]?",
  "gap",
  "gap-[xy]",
  "space-[xy]",
  "size",
  "w",
  "h",
  "min-w",
  "max-w",
  "min-h",
  "max-h",
  "inset",
  "inset-[xy]",
  "top",
  "right",
  "bottom",
  "left",
  "basis",
  // shape and type
  "rounded",
  "rounded-[a-z]{1,2}",
  "leading",
  "tracking",
  "z",
  "opacity",
  "blur",
  "duration",
  "delay",
];

const PATTERN = new RegExp(
  String.raw`(?<![\w-])(?:-)?(?:${VALUE_UTILITIES.join("|")})-\[([^\]\s]+)\]`,
  "g",
);

const ONLY_VARIABLE = /^(?:\w+:)?var\(--[\w-]+\)$/;

export interface ArbitraryValue {
  /** The offending class, for example `w-[13px]`. */
  match: string;
  line: number;
}

export function findArbitraryValues(source: string): ArbitraryValue[] {
  const found: ArbitraryValue[] = [];

  source.split("\n").forEach((text, index) => {
    for (const match of text.matchAll(PATTERN)) {
      const value = match[1];

      if (value !== undefined && ONLY_VARIABLE.test(value)) continue;

      found.push({ match: match[0], line: index + 1 });
    }
  });

  return found;
}
