export type TemperatureUnit = "celsius" | "fahrenheit";
// Input must be a canonical Celsius reading, not an already formatted Fahrenheit value.
export function formatTemperature(value: unknown, unit: TemperatureUnit): string {
  if (value == null || (typeof value !== "number" && typeof value !== "string") || String(value).trim() === "") return "—";
  const c = Number(value);
  if (!Number.isFinite(c)) return "—";
  const shown = unit === "fahrenheit" ? c * 9 / 5 + 32 : c;
  return String(Math.round(shown * 10) / 10) + (unit === "fahrenheit" ? "°F" : "°C");
}
// Only explicitly Celsius-labelled readings are converted. Do not infer units.
export function formatTemperatureLabel(label: string, unit: TemperatureUnit): string {
  return unit === "fahrenheit" ? label.replace(/(-?\d+(?:\.\d+)?)\s*°C\b/g, (_, c: string) => formatTemperature(c, unit)) : label;
}
