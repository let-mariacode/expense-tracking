import { describe, expect, it } from "vitest";
import { findArbitraryValues } from "./arbitrary-values.ts";

/**
 * Files from the shadcn/ui generator that still carry arbitrary values.
 * Do not add to this list; fix the file instead.
 */
const EXEMPT = ["/components/ui/native-select.tsx"];

const sources = import.meta.glob("/src/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

describe("findArbitraryValues", () => {
  it("flags hard-coded colours, sizes and radii", () => {
    const found = findArbitraryValues(
      `<div className="bg-[#0b0e17] w-[13px] md:p-[7px] rounded-[10px] text-[0.8rem]" />`,
    );

    expect(found.map((item) => item.match)).toEqual([
      "bg-[#0b0e17]",
      "w-[13px]",
      "p-[7px]",
      "rounded-[10px]",
      "text-[0.8rem]",
    ]);
  });

  it("allows variables, grid templates and arbitrary variants", () => {
    const found = findArbitraryValues(
      `"bg-[var(--card)] grid-cols-[1fr_auto] has-[>svg]:grid data-[slot=x]:p-2 [&_svg]:size-4"`,
    );

    expect(found).toEqual([]);
  });
});

describe("design tokens", () => {
  it("source has no Tailwind arbitrary values (use tokens or the theme)", () => {
    const offenders = Object.entries(sources)
      .filter(([path]) => !path.includes(".test.") && !path.includes("/design/"))
      .filter(([path]) => !EXEMPT.some((exempt) => path.endsWith(exempt)))
      .flatMap(([path, source]) =>
        findArbitraryValues(source).map((item) => `${path}:${item.line} ${item.match}`),
      );

    expect(offenders).toEqual([]);
  });
});
