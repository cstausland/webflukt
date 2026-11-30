// Units to show values in. Recordings stay in the units Flukt recorded them in (SI, unless a
// recorder says otherwise); a chart converts them for display with Flukt's own conversions.

/** Units offered for a recorded unit, the recorded one first. Flukt checks each conversion. */
const choices: Record<string, string[]> = {
  m: ["m", "km", "ft", "nmi"],
  "m/s": ["m/s", "km/h", "kt", "ft/s"],
  "m/s^2": ["m/s^2", "g0", "ft/s^2"],
  rad: ["rad", "deg"],
  "rad/s": ["rad/s", "deg/s"],
  "rad/s^2": ["rad/s^2", "deg/s^2"],
  s: ["s", "min", "h", "d"],
  kg: ["kg", "lb", "t"],
  "kg/s": ["kg/s", "lb/s"],
  N: ["N", "kN", "lbf"],
  "N m": ["N m", "kN m"],
  Pa: ["Pa", "kPa", "hPa", "bar"],
  K: ["K", "degC", "degF"],
  "kg/m^3": ["kg/m^3", "g/cm^3"],
  "m^2": ["m^2", "ft^2"],
  W: ["W", "kW"],
  "W/m^2": ["W/m^2", "kW/m^2"],
};

/** The units a value recorded in `unit` may be shown in, `unit` itself first. */
export function unitChoices(unit: string): string[] {
  return choices[unit] ?? [unit];
}

/** The unit to show a value in unless the user chose one: angles in degrees, others as recorded. */
export function defaultUnit(unit: string): string {
  if (unit === "rad") return "deg";
  if (unit === "rad/s") return "deg/s";
  return unit;
}

/** Every recorded unit with choices, for the test that Flukt converts each of them. */
export const unitsWithChoices = Object.keys(choices);
