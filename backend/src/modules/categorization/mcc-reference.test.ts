import { describe, expect, it } from "vitest";

import { MCC_REFERENCE } from "./mcc-reference.data.js";
import { mccInfo } from "./mcc-reference.js";
import { MCC_CATEGORIES } from "./mcc.js";

describe("MCC reference", () => {
  it("describes a code in Ukrainian and English, with its group", () => {
    expect(mccInfo("5411")).toEqual({
      mcc: "5411",
      group: "ROS",
      groupNameUk: "Послуги роздрібної торгівлі",
      groupNameEn: "Retail Outlet Services",
      nameUk: "Продукти",
      nameEn: "Grocery",
    });
  });

  it("pads a number to four digits and knows nothing of unlisted codes", () => {
    expect(mccInfo(742)?.nameUk).toBe("Ветеринарні послуги");
    expect(mccInfo("0001")).toBeUndefined();
    expect(mccInfo(null)).toBeUndefined();
    expect(mccInfo(undefined)).toBeUndefined();
  });

  it("covers the whole dataset, every entry with both names", () => {
    const entries = Object.entries(MCC_REFERENCE);

    expect(entries.length).toBeGreaterThan(1000);

    for (const [mcc, [group, uk, en]] of entries) {
      expect(mcc).toMatch(/^\d{4}$/);
      expect(group).toMatch(/^[A-Z]+$/);
      expect(uk.length).toBeGreaterThan(0);
      expect(en.length).toBeGreaterThan(0);
    }
  });

  it("lists every single code of the hand-written category mapping", () => {
    const unknown = Object.values(MCC_CATEGORIES)
      .flat()
      .filter((range): range is number => typeof range === "number")
      .map((code) => String(code).padStart(4, "0"))
      .filter((code) => !MCC_REFERENCE[code]);

    expect(unknown).toEqual([]);
  });
});
