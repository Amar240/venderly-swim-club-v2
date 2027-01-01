import { GraylynWeatherScene, type SkyPhase } from "./GraylynWeatherScene";
import { useEffect, useState, type CSSProperties } from "react";
import {
  ArrowUpRight, Cloud, CloudDrizzle, CloudLightning, CloudSun, Droplet, Moon, Snowflake, Sun, Wind,
} from "lucide-react";

import { hour, observationSchema, observationTemperature, parseForecast, weatherAtmosphere, weatherWindow,
  type ForecastPeriod, type Observation } from "./graylynWeather";

const forecastUrl = "https://api.weather.gov/gridpoints/PHI/39,70/forecast/hourly";
const observationUrl = "https://api.weather.gov/stations/KILG/observations/latest";
const forecastPage = "https://forecast.weather.gov/MapClick.php?lat=39.805&lon=-75.516";
const clubTime = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
const clubHour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric" });
const clubClock = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" });
const clubDate = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" });

async function getWeather(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
  if (!response.ok) throw new Error("Weather service unavailable");
  return (await response.json() as { properties: unknown }).properties;
}

function skyPhase(periods: ForecastPeriod[] | undefined, selectedTime: number, daytime: boolean): SkyPhase {
  const transition = periods?.find((period, index) => {
    const previous = periods[index - 1];
    const distance = Date.parse(period.startTime) - selectedTime;
    return previous && previous.isDaytime !== period.isDaytime && distance > -hour && distance <= hour;
  });
  if (transition) return transition.isDaytime ? "dawn" : "dusk";
  return daytime ? "day" : "night";
}

function skyPosition(periods: ForecastPeriod[] | undefined, clockHour: number, daylight: boolean) {
  const changeHour = (day: boolean, fallback: number) => {
    const change = periods?.find((period, index) => index > 0 &&
      period.isDaytime === day && periods[index - 1].isDaytime !== day);
    return change ? Number(clubClock.format(new Date(change.startTime))) : fallback;
  };
  const sunrise = changeHour(true, 7);
  const sunset = changeHour(false, 19);
  const offset = daylight ? clockHour - sunrise : (clockHour - sunset + 24) % 24;
  const duration = daylight ? sunset - sunrise : 24 - sunset + sunrise;
  return Math.min(1, Math.max(0, offset / Math.max(1, duration)));
}

function weatherIcon(description: string, day: boolean) {
  const conditions = description.toLowerCase();
  const atmosphere = weatherAtmosphere(conditions);
  if (atmosphere === "storm") return CloudLightning;
  if (atmosphere === "snow") return Snowflake;
  if (atmosphere === "rain") return CloudDrizzle;
  if (day && /partly|mostly sunny/.test(conditions)) return CloudSun;
  if (atmosphere === "cloud") return Cloud;
  return day ? Sun : Moon;
}

function visitTip(period: ForecastPeriod, measured?: number, condition?: string) {
  const precipitation = period.probabilityOfPrecipitation.value;
  const temperatureF = measured ?? (period.temperatureUnit === "F" ? period.temperature : period.temperature * 1.8 + 32);
  if (/thunder/i.test(period.shortForecast) || /thunder/i.test(condition ?? "")) return "Thunderstorms are possible. Check for club updates before heading over.";
  if (weatherAtmosphere(condition ?? period.shortForecast) === "snow") return "Wintry conditions. Check club updates before traveling.";
  if (precipitation !== null && precipitation >= 40) return "Wet weather is possible. Check the forecast again before leaving.";
  if (temperatureF < 60) return "Cool weather is in the forecast. Bring a layer if you’re stopping by.";
  if (temperatureF >= 85) return "A hot hour is in the forecast. Bring water and plan for shade.";
  if (precipitation !== null && precipitation < 20) return "Little precipitation is forecast for this hour.";
  return "Check local conditions and club hours before you leave.";
}

export function GraylynForecast() {
  const [attempt, setAttempt] = useState(0);
  const [periods, setPeriods] = useState<ForecastPeriod[]>();
  const [observation, setObservation] = useState<Observation | null>();
  const [selectedStart, setSelectedStart] = useState<string>();
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    let active = true;
    let request: AbortController | undefined;
    let timeout: number | undefined;
    const refresh = () => {
      request?.abort();
      window.clearTimeout(timeout);
      const controller = new AbortController();
      request = controller;
      timeout = window.setTimeout(() => controller.abort(), 10000);
      setNow(Date.now());
      const hourly = getWeather(forecastUrl, controller.signal)
        .then(parseForecast)
        .then(data => { if (active && request === controller) setPeriods(data); })
        .catch(() => { if (active && request === controller) setPeriods([]); });
      const current = getWeather(observationUrl, controller.signal)
        .then(data => observationSchema.parse(data))
        .then(data => { if (active && request === controller) setObservation(data); })
        .catch(() => { if (active && request === controller) setObservation(null); });
      const requestTimeout = timeout;
      void Promise.all([hourly, current]).finally(() => window.clearTimeout(requestTimeout));
    };
    refresh();
    const interval = window.setInterval(refresh, 15 * 60 * 1000);
    const clock = window.setInterval(() => setNow(Date.now()), 30_000);
    const resume = () => { if (!document.hidden) refresh(); };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", refresh);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", refresh);
      window.clearInterval(clock);
      active = false;
      window.clearInterval(interval);
      window.clearTimeout(timeout);
      request?.abort();
    };
  }, [attempt]);

  const { current: currentHour, upcoming } = weatherWindow(periods, now);
  const index = upcoming.findIndex(p => p.startTime === selectedStart) + 1;
  const period = index === 0 ? currentHour : upcoming[index - 1];
  const measured = index === 0 ? observationTemperature(observation, now) : undefined;
  const temperature = measured ?? period?.temperature;
  const condition = measured !== undefined ? observation?.textDescription || period?.shortForecast : period?.shortForecast;
  const selectedTime = index === 0 || !period ? now : Date.parse(period.startTime);
  const clockHour = Number(clubClock.format(selectedTime));
  const daytime = period?.isDaytime ?? (clockHour >= 7 && clockHour < 18);
  const phase = skyPhase(periods, selectedTime, daytime);
  const atmosphere = condition ? weatherAtmosphere(condition) : "cloud";
  const windSpeeds = period?.windSpeed.match(/\d+/g)?.map(Number) ?? [];
  const windy = windSpeeds.some((speed) => speed >= 8) || /windy|breez/i.test(condition ?? "");
  const hot = phase === "day" && atmosphere === "clear" && (temperature ?? 0) >= 82 &&
    (measured !== undefined || period?.temperatureUnit === "F");
  const Icon = condition ? weatherIcon(condition, daytime) : Cloud;
  const precipitation = period?.probabilityOfPrecipitation.value;
  const ticks = upcoming.length < 4 ? [upcoming.length] : [Math.round(upcoming.length / 3), Math.round(upcoming.length * 2 / 3), upcoming.length];
  const showReading = temperature !== undefined;
  const label = index === 0 ? "Now" : clubDate.format(selectedTime);
  const timeLabel = `${clubTime.format(selectedTime)} ET`;
  const source = index > 0 ? "National Weather Service · Hourly forecast"
    : measured !== undefined && observation ? `Observed at Wilmington Airport · ${clubTime.format(new Date(observation.timestamp))} ET`
    : observation === undefined ? "Current-hour forecast · checking observations" : "Current-hour forecast";

  return (
    <section id="graylyn-forecast" className="my-graylyn-forecast" tabIndex={-1} aria-labelledby="graylyn-forecast-heading" data-phase={phase}>
      {showReading && <GraylynWeatherScene phase={phase} daytime={daytime} atmosphere={atmosphere} windy={windy} hot={hot} position={skyPosition(periods, clockHour, daytime)} />}
      <header>
        <p className="my-graylyn-meta">North Wilmington, Delaware</p>
        <h2 id="graylyn-forecast-heading">Plan your visit</h2>
        <p>{period ? visitTip(period, measured, condition) : "Check local conditions and club hours before you leave."}</p>
        <a className="my-graylyn-forecast-source" href={forecastPage}>National Weather Service <ArrowUpRight size={15} aria-hidden="true" /></a>
      </header>
      <div className="my-graylyn-weather">
        <div className="my-graylyn-weather-reading">
          <div>
            <p className="my-graylyn-weather-time">{label}<span>{timeLabel}</span></p>
            {showReading ? <>
              <p className="my-graylyn-temperature">{temperature}°<small>{measured !== undefined ? "F" : period?.temperatureUnit}</small></p>
              <p className="my-graylyn-weather-condition">{condition ?? "Conditions unavailable"}</p>
              <p className="my-graylyn-weather-source">{source}</p>
            </> : <p role="status">{periods === undefined || observation === undefined ? "Checking local weather…" : "Weather is unavailable for this hour."}</p>}
          </div>
          {showReading && <div className="my-graylyn-weather-details">
            <Icon className="my-graylyn-weather-icon" size={62} strokeWidth={1.15} aria-hidden="true" />
            {precipitation != null && <span><Droplet size={15} aria-hidden="true" /> {precipitation}% precipitation</span>}
            {period?.windSpeed && <span><Wind size={15} aria-hidden="true" /> {period.windSpeed} forecast wind</span>}
          </div>}
        </div>
        {upcoming.length > 0 ? <div className="my-graylyn-weather-timeline">
          <div className="my-graylyn-weather-timeline-heading">
            <label htmlFor="graylyn-weather-hour">{upcoming.length === 24 ? "Next 24 hours" : "Hourly outlook"}</label>
            {index === 0 ? <span>Drag to explore</span> :
              <button type="button" onClick={() => setSelectedStart(undefined)}>Back to now</button>}
          </div>
          <input id="graylyn-weather-hour" type="range" min={0} max={upcoming.length} step={1} value={index}
            style={{ "--weather-progress": `${index / upcoming.length * 100}%` } as CSSProperties}
            aria-valuetext={`${label}, ${timeLabel}${showReading ? `, ${temperature} degrees, ${condition ?? "conditions unavailable"}` : ""}${precipitation != null ? `, ${precipitation} percent precipitation` : ""}`}
            onChange={(event) => setSelectedStart(upcoming[event.currentTarget.valueAsNumber - 1]?.startTime)} />
          <div className="my-graylyn-weather-ticks" aria-hidden="true">
            <span>Now</span>
            {ticks.map((tick) => <span key={tick}>{clubHour.format(new Date(upcoming[tick - 1].startTime))}</span>)}
          </div>
        </div> : periods !== undefined && <p className="my-graylyn-weather-timeline">Hourly forecast unavailable.{" "}
          <button className="underline" type="button" onClick={() => {
            setPeriods(undefined);
            setSelectedStart(undefined);
            setAttempt(value => value + 1);
          }}>Try again</button></p>}
      </div>
      <button type="button" className="my-graylyn-next-scene" onClick={() => {
        const reviews = document.getElementById("graylyn-reviews");
        reviews?.focus({ preventScroll: true });
        reviews?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
      }}>Club reviews <ArrowUpRight size={16} aria-hidden="true" /></button>
    </section>
  );
}
