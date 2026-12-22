import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MonthBars } from "./AnalyticsCharts.tsx";

import "@/i18n/index.ts";

const point = (key: string, expenses: string) => ({ key, income: "100", expenses, net: "0" });

const chart = (expenses: string) =>
  render(
    <MonthBars
      points={[point("2026-11", "200"), point("2026-12", expenses)]}
      selected="2026-12"
      onSelect={() => {}}
      currency="UAH"
      compact={false}
    />,
  );

describe("MonthBars", () => {
  it("draws a month with more refunded than spent below the line", () => {
    chart("-50");

    expect(screen.getByTestId("below-zero-2026-12")).toHaveStyle({ height: "50px" });
    expect(screen.getByTestId("below-zero-2026-11")).toHaveStyle({ height: "0px" });
  });

  it("has nothing below the line otherwise", () => {
    chart("50");

    expect(screen.queryByTestId("below-zero-2026-12")).not.toBeInTheDocument();
  });
});
