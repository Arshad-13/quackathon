import { CheckProblem, type Tools } from "../types.ts";

const ROUTE = "open-meteo-geocoding:get:/v1/search";
const RESULT_LIMIT = 100;
const UNREADABLE = "Open-Meteo sent a place lookup we couldn't read";
const BIG_CITY = 100_000;
const DOMINANCE = 10;
// What people type, where it differs from the country code.
const COUNTRY_ALIASES = new Map([["uk", "gb"], ["usa", "us"]]);
// Country codes that are also US state abbreviations: "CA" may mean Canada or California.
const STATE_OR_COUNTRY = new Map([
  ["al", "alabama"], ["ar", "arkansas"], ["az", "arizona"], ["ca", "california"], ["co", "colorado"],
  ["de", "delaware"], ["ga", "georgia"], ["id", "idaho"], ["il", "illinois"], ["in", "indiana"],
  ["ky", "kentucky"], ["la", "louisiana"], ["ma", "massachusetts"], ["md", "maryland"], ["me", "maine"],
  ["mn", "minnesota"], ["mo", "missouri"], ["ms", "mississippi"], ["mt", "montana"], ["nc", "north carolina"],
  ["ne", "nebraska"], ["pa", "pennsylvania"], ["sc", "south carolina"], ["sd", "south dakota"],
  ["tn", "tennessee"], ["va", "virginia"],
]);

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// NFC, so that an accent typed as a separate character still matches.
export const cleanText = (value: string) => value.normalize("NFC").trim().replace(/\s+/g, " ");

export function validCoordinate(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= max;
}

type Place = { id: number; latitude: number; longitude: number; label: string; timezone?: string };

export function placeProblem(value: string | undefined): string | undefined {
  if (!value || value.split(",").some((part) => !part.trim()))
    return "Enter a place, optionally followed by its region or country after a comma";
}

/**
 * A city far bigger than its namesakes is the one people mean, so hamlets don't block "Pune" or "London".
 * The report shows the matched place, so people can see which was used.
 */
function dominantPlace(places: Record<string, unknown>[]) {
  const size = (place?: Record<string, unknown>) => Number(place?.population ?? 0);
  const [first, second] = [...places].sort((a, b) => size(b) - size(a));
  if (size(first) >= BIG_CITY && size(first) >= DOMINANCE * size(second)) return first;
}

/** Open-Meteo also finds places by old names: "Bombay" can bring Mumbai along with a village called Bombay. */
function overshadowed(match: Record<string, unknown>, results: Record<string, unknown>[]) {
  const size = Number(match.population ?? 0);
  return results.some((other) => {
    const { population } = other;
    return other !== match && typeof population === "number" && Number.isFinite(population) &&
      population >= BIG_CITY && population >= DOMINANCE * size;
  });
}

export async function resolvePlace(value: string, tools: Tools): Promise<Place> {
  const problem = placeProblem(value);
  if (problem) throw new CheckProblem(problem);
  const [name, ...rest] = value.split(",").map(cleanText);
  const hints = rest.map((hint) => COUNTRY_ALIASES.get(hint.toLowerCase()) ?? hint.toLowerCase());
  const answer = await tools.use({
    need: "coordinates for a named place",
    accept: (routeId) => routeId === ROUTE,
    backupRouteIds: [ROUTE],
    request: { query: { name, count: String(RESULT_LIMIT), language: "en" } },
  });

  if (!isObject(answer) || "error" in answer) throw new CheckProblem(UNREADABLE);
  const results = "results" in answer ? answer.results : [];
  // Open-Meteo omits results on a successful search with no matches.
  if (!Array.isArray(results) || (!("results" in answer) &&
      (typeof answer.generationtime_ms !== "number" || !Number.isFinite(answer.generationtime_ms))))
    throw new CheckProblem(UNREADABLE);

  const matches = [];
  for (const entry of results) {
    if (!isObject(entry) || typeof entry.name !== "string" || !entry.name.trim())
      throw new CheckProblem(UNREADABLE);
    if (cleanText(entry.name).toLowerCase() !== name.toLowerCase()) continue;
    const areas = [entry.admin4, entry.admin3, entry.admin2, entry.admin1, entry.country, entry.country_code];
    if (areas.some((area) => area !== undefined && typeof area !== "string"))
      throw new CheckProblem(UNREADABLE);
    const { population } = entry;
    if (population !== undefined &&
        (typeof population !== "number" || !Number.isFinite(population) || population < 0))
      throw new CheckProblem(UNREADABLE);
    const normalized = areas.map((area) => typeof area === "string" ? cleanText(area).toLowerCase() : "");
    const [, , , state, , code] = normalized;
    const inState = (hint: string) => code === "us" && STATE_OR_COUNTRY.get(hint) === state;
    if (hints.every((hint) => normalized.includes(hint) || inState(hint)))
      matches.push(entry);
  }

  // A full list may have left places out, so a lone match in it is not proof that there is only one.
  const full = results.length >= RESULT_LIMIT;
  const match = matches.length === 1 && !full ? matches[0] : dominantPlace(matches);
  if (!match || (!hints.length && matches.length === 1 && overshadowed(match, results))) {
    if (matches.length === 0 && !full) throw new CheckProblem("Open-Meteo found no exact match for this place");
    throw new CheckProblem("Several places match this name. Add or change the region or country after a comma");
  }
  const { id, latitude, longitude, timezone, admin1, country, country_code } = match;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 ||
      !validCoordinate(latitude, 90) || !validCoordinate(longitude, 180))
    throw new CheckProblem("Open-Meteo did not provide valid coordinates for this place");

  const label = [...new Set([match.name, admin1, country || country_code]
    .filter((part): part is string => typeof part === "string" && !!part.trim()).map(cleanText))].join(", ");
  return { id, latitude, longitude, label, ...(typeof timezone === "string" && { timezone }) };
}
