import { describe, expect, it } from "vitest";

import { axisLabel, niceStep, niceTicks } from "./AnalyticsCharts.tsx";

describe("axisLabel", () => {
  it("uses thousands for a wide step", () => {
    expect(axisLabel(140000, false, 20000)).toBe("140k");
    expect(axisLabel(140000, true, 20000)).toBe("140");
    expect(axisLabel(1500, false, 500 * 2)).toBe("1.5k");
  });

  it("uses whole units for a step under 1 000, with a real minus sign", () => {
    expect(axisLabel(1200, false, 200)).toBe("1200");
    expect(axisLabel(-5, true, 5)).toBe("−5");
    expect(axisLabel(0, true, 5)).toBe("0");
  });

  it("uses decimals for steps under 1", () => {
    expect(axisLabel(0.5, false, 0.5)).toBe("0.5");
  });
});

describe("niceTicks", () => {
  it("picks round values covering the range", () => {
    expect(niceStep(25, 3)).toBe(10);
    expect(niceTicks(-3.2, 22.4)).toEqual([-10, 0, 10, 20, 30]);
  });

  it("handles a tiny range", () => {
    const ticks = niceTicks(0.9, 1.1);

    expect(ticks[0]).toBeLessThanOrEqual(0.9);
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(1.1);
  });
});
