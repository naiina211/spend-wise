const FALLBACK = ["UTC", "Africa/Cairo", "Africa/Johannesburg", "Africa/Lagos", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/New_York",
  "America/Sao_Paulo", "Asia/Dubai", "Asia/Kolkata", "Asia/Shanghai", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney", "Europe/Berlin", "Europe/London",
  "Europe/Paris", "Pacific/Auckland"];

// Browsers still list some zones under their old names (India is "Asia/Calcutta"). The server only knows the current
// IANA names, so these are translated, both in the list and for "this device's timezone". Each target was checked
// against the server's zone database.
export const MODERN_NAME = {
  "Africa/Asmera": "Africa/Asmara", "America/Buenos_Aires": "America/Argentina/Buenos_Aires", "America/Catamarca": "America/Argentina/Catamarca",
  "America/Cordoba": "America/Argentina/Cordoba", "America/Godthab": "America/Nuuk", "America/Indianapolis": "America/Indiana/Indianapolis",
  "America/Jujuy": "America/Argentina/Jujuy", "America/Louisville": "America/Kentucky/Louisville", "America/Mendoza": "America/Argentina/Mendoza",
  "Asia/Calcutta": "Asia/Kolkata", "Asia/Katmandu": "Asia/Kathmandu", "Asia/Rangoon": "Asia/Yangon", "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Atlantic/Faeroe": "Atlantic/Faroe", "Europe/Kiev": "Europe/Kyiv", "Pacific/Enderbury": "Pacific/Kanton", "Pacific/Ponape": "Pacific/Pohnpei", "Pacific/Truk": "Pacific/Chuuk",
};
export const normalizeTimezone = (zone) => MODERN_NAME[zone] ?? zone;

/** IANA timezones grouped by region for a <select>. The user's current value is always included, even if this
 *  browser's list spells it differently (for example Asia/Kolkata vs Asia/Calcutta). */
export function timezoneGroups(current) {
  let zones;
  try { zones = Intl.supportedValuesOf("timeZone"); } catch { zones = FALLBACK; }
  const all = new Set(zones.map(normalizeTimezone));
  all.add("UTC");
  if (current) all.add(current);
  const groups = {};
  [...all].sort().forEach((zone) => {
    const region = zone.includes("/") ? zone.split("/")[0] : "General";
    (groups[region] ??= []).push({ value: zone, label: zone.includes("/") ? zone.split("/").slice(1).join(" / ").replaceAll("_", " ") : zone });
  });
  return Object.entries(groups).map(([region, items]) => ({ region, items })).sort((a, b) => (a.region === "General" ? -1 : b.region === "General" ? 1 : a.region.localeCompare(b.region)));
}

export function deviceTimezone() {
  try { return normalizeTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone) || null; } catch { return null; }
}
