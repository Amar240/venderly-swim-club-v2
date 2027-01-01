import { z } from "zod";

// Zod otherwise tries to build code from text, which this site's Content-Security-Policy blocks and reports.
z.config({ jitless: true });

export const hour = 3_600_000;
const timestamp = z.string().refine(value => Number.isFinite(Date.parse(value)));
const forecastPeriod = z.object({
  startTime: timestamp,
  endTime: timestamp,
  isDaytime: z.boolean(),
  temperature: z.number().finite(),
  temperatureUnit: z.enum(["F", "C"]),
  shortForecast: z.string().trim().min(1),
  probabilityOfPrecipitation: z.object({ value: z.number().min(0).max(100).nullable() }).catch({ value: null }),
  windSpeed: z.string().catch(""),
}).refine(p => Date.parse(p.endTime) > Date.parse(p.startTime));

export type ForecastPeriod = z.infer<typeof forecastPeriod>;
export const observationSchema = z.object({
  timestamp,
  temperature: z.object({ unitCode: z.string(), value: z.number().finite().nullable() }),
  textDescription: z.string().trim().catch(""),
});
export type Observation = z.infer<typeof observationSchema>;

export function parseForecast(properties: unknown) {
  const { periods } = z.object({ periods: z.array(z.unknown()) }).parse(properties);
  const valid = periods.flatMap(item => {
    const parsed = forecastPeriod.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
  if (!valid.length) throw new Error("No valid forecast periods");
  return valid.sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
}

export function observationTemperature(observation: Observation | null | undefined, now: number) {
  if (!observation || observation.temperature.value === null) return;
  const age = now - Date.parse(observation.timestamp);
  if (!Number.isFinite(age) || age < 0 || age > 2 * hour) return;
  switch (observation.temperature.unitCode) {
    case "wmoUnit:degC": return Math.round(observation.temperature.value * 9 / 5 + 32);
    case "wmoUnit:degF": return Math.round(observation.temperature.value);
  }
}

export function weatherAtmosphere(description: string) {
  if (/thunder/i.test(description)) return "storm";
  if (/snow|sleet|flurries|ice pellets|blizzard|wintry mix/i.test(description)) return "snow";
  if (/rain|shower|drizzle/i.test(description)) return "rain";
  if (/cloud|fog|overcast|haze|mostly sunny|partly sunny|mist/i.test(description)) return "cloud";
  return "clear";
}

export function weatherWindow(periods: ForecastPeriod[] | undefined, now: number) {
  const current = periods?.find(p => Date.parse(p.startTime) <= now && Date.parse(p.endTime) > now);
  const upcoming = periods?.filter(p => Date.parse(p.startTime) > now && Date.parse(p.startTime) <= now + 24 * hour) ?? [];
  return { current, upcoming };
}
