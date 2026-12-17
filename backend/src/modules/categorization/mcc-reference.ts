import { MCC_GROUPS, MCC_REFERENCE } from "./mcc-reference.data.js";

export interface MccInfo {
  mcc: string;
  group: string;
  groupNameUk: string;
  groupNameEn: string;
  nameUk: string;
  nameEn: string;
}

export function mccInfo(code: string | number | null | undefined): MccInfo | undefined {
  if (code === null || code === undefined) return undefined;

  const mcc = String(code).padStart(4, "0");

  const entry = MCC_REFERENCE[mcc];

  if (!entry) return undefined;

  const [group, nameUk, nameEn] = entry;
  const [groupNameUk, groupNameEn] = MCC_GROUPS[group] ?? [group, group];

  return { mcc, group, groupNameUk, groupNameEn, nameUk, nameEn };
}
