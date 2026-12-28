import type { TFunction } from "i18next";

import { monthName } from "./view.ts";

export const monthWord = (
  t: TFunction,
  key: string,
  form: "monthsNom" | "monthsLoc" | "monthsIns",
) => t(`analytics.${form}.${monthName(key)}` as "analytics.monthsNom.m01");
