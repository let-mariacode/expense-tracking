const RENAMED_TIME_ZONES: Record<string, string> = { "Europe/Kiev": "Europe/Kyiv" };

export function timeZoneOptions(current: string): string[] {
  const known =
    typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];

  const offered = known.map((zone) => RENAMED_TIME_ZONES[zone] ?? zone);

  return [...new Set(["UTC", ...offered, current])].toSorted();
}
