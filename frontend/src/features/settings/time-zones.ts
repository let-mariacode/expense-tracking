/** Zones some browsers still list under an outdated name, with the name to offer instead. */
const RENAMED_TIME_ZONES: Record<string, string> = { "Europe/Kiev": "Europe/Kyiv" };

/** IANA names the browser knows, with UTC, and the current value even if the browser does not list it. */
export function timeZoneOptions(current: string): string[] {
  const known =
    typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];

  const offered = known.map((zone) => RENAMED_TIME_ZONES[zone] ?? zone);

  return [...new Set(["UTC", ...offered, current])].toSorted();
}
