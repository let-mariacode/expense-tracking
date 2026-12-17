const VALUE_UTILITIES = [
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
