import { CheckProblem, type Checker } from "../types.ts";
import { isObject, placeProblem, resolvePlace, validCoordinate } from "./place.ts";

const ROUTE = "open-meteo:get:/v1/forecast";
const DAY_MS = 86_400_000;
// Open-Meteo reaches this many days past today's date in UTC, wherever the place is.
const REACH_DAYS = 15;
const DAYS_PROBLEM = "Enter a whole number of forecast days from 1 to 16";

function forecastDays(value: string | undefined): number {
  const text = value?.trim() ?? "";
  const days = Number(text);
  if (!/^\d+$/.test(text) || days < 1 || days > 16) throw new CheckProblem(DAYS_PROBLEM);
  return days;
}

export const weather: Checker = {
  type: "weather",
  label: "Rain forecast",
  fields: [
    { name: "place", label: "Place", example: "Pune, Maharashtra, India" },
    { name: "days", label: "Days to add up, starting today (1 to 16)", example: "3" },
  ],
  limit: { kind: "number", label: "Total rain in mm", op: "<=", example: 10 },
  validate(input) {
    const problem = placeProblem(input.place);
    if (problem) return problem;
    try {
      forecastDays(input.days);
    } catch {
      return DAYS_PROBLEM;
    }
    return undefined;
  },
  async read(input, tools) {
    const days = forecastDays(input.days);
    const place = await resolvePlace(input.place, tools);
    const calendar = localCalendar(place.timezone);
    if (!calendar) throw new CheckProblem("Open-Meteo did not identify the place's time zone");
    // Ask for exact local dates: Open-Meteo's own day count starts from today in UTC.
    const now = new Date();
    const today = localDate(calendar, now);
    const end = addDays(today, days - 1);
    if (end > addDays(now.toISOString().slice(0, 10), REACH_DAYS))
      throw new CheckProblem("Open-Meteo's forecast doesn't reach that far yet. Try 15 days");
    const answer = await tools.use({
      need: "daily rain and showers forecast for coordinates",
      accept: (routeId) => routeId === ROUTE,
      backupRouteIds: [ROUTE],
      request: { query: {
        latitude: String(place.latitude),
        longitude: String(place.longitude),
        daily: "rain_sum,showers_sum",
        precipitation_unit: "mm",
        start_date: today,
        end_date: end,
        timezone: "auto",
      } },
    });
    const { actual, first, last } = readForecast(answer, days, calendar, today);
    const period = first === last ? first : `${first} to ${last}`;
    return {
      actual,
      unit: "mm",
      source: { name: "Open-Meteo", url: "https://open-meteo.com/en/docs" },
      matched: `${place.label} (${period}, ${place.timezone})`,
    };
  },
};

function localCalendar(timeZone: unknown): Intl.DateTimeFormat | undefined {
  if (typeof timeZone !== "string") return;
  try {
    return new Intl.DateTimeFormat("en", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  } catch {
    return;
  }
}

function localDate(calendar: Intl.DateTimeFormat, time: Date): string {
  const parts = new Map(calendar.formatToParts(time).map(({ type, value }) => [type, value]));
  return `${parts.get("year")}-${parts.get("month")}-${parts.get("day")}`;
}

/** Moves a YYYY-MM-DD date on by whole days. */
function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function readForecast(answer: unknown, days: number, calendar: Intl.DateTimeFormat, today: string) {
  const unreadable = new CheckProblem("Open-Meteo did not provide a complete daily rainfall forecast in millimetres");
  if (!isObject(answer) || "error" in answer || !isObject(answer.daily) || !isObject(answer.daily_units) ||
      !validCoordinate(answer.latitude, 90) || !validCoordinate(answer.longitude, 180))
    throw unreadable;
  const zone = localCalendar(answer.timezone);
  if (zone?.resolvedOptions().timeZone !== calendar.resolvedOptions().timeZone)
    throw new CheckProblem("Open-Meteo returned a forecast in a different time zone");

  const { time, rain_sum: rain, showers_sum: showers } = answer.daily;
  const units = answer.daily_units;
  if (units.time !== "iso8601" || units.rain_sum !== "mm" || units.showers_sum !== "mm" ||
      !Array.isArray(time) || time.length !== days ||
      !isRainSeries(rain, days) || !isRainSeries(showers, days))
    throw unreadable;

  const first = time[0];
  if (first !== today) throw new CheckProblem("Open-Meteo's forecast does not start on the date we asked for");
  for (let day = 0; day < days; day++) {
    if (time[day] !== addDays(first, day)) throw unreadable;
  }

  const actual = sumMeasurements([...rain, ...showers]);
  if (!Number.isFinite(actual)) throw unreadable;
  return { actual, first, last: time[days - 1] };
}

function isRainSeries(value: unknown, days: number): value is number[] {
  return Array.isArray(value) && value.length === days &&
    Array.from(value).every((amount) => typeof amount === "number" && Number.isFinite(amount) && amount >= 0);
}

/** Add the provider's decimal measurements before converting the total back to a number. */
function sumMeasurements(values: number[]): number {
  const terms = values.map((value) => {
    const [mantissa, exponent = "0"] = String(value).split("e");
    const [whole, fraction = ""] = mantissa.split(".");
    return { digits: BigInt(whole + fraction), scale: Number(exponent) - fraction.length };
  });
  const scale = Math.min(...terms.map((term) => term.scale));
  const total = terms.reduce((sum, term) => sum + term.digits * 10n ** BigInt(term.scale - scale), 0n);
  return Number(`${total}e${scale}`);
}
