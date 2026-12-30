import { CheckProblem, type Tools } from "../types.ts";

const ROUTE = "open-meteo-geocoding:get:/v1/search";
const RESULT_LIMIT = 100;
const UNREADABLE = "Open-Meteo sent a place lookup we couldn't read";

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const cleanText = (value: string) => value.trim().replace(/\s+/g, " ");

export function validCoordinate(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= max;
}

type Place = { id: number; latitude: number; longitude: number; label: string; timezone?: string };

export function placeProblem(value: string | undefined): string | undefined {
  if (!value || value.split(",").some((part) => !part.trim()))
    return "Enter a place, optionally followed by its region or country after a comma";
}

export async function resolvePlace(value: string, tools: Tools): Promise<Place> {
  const problem = placeProblem(value);
  if (problem) throw new CheckProblem(problem);
  const [name, ...hints] = value.split(",").map(cleanText);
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
    const normalized = areas.map((area) => typeof area === "string" ? cleanText(area).toLowerCase() : "");
    if (hints.every((hint) => normalized.includes(hint.toLowerCase()))) matches.push(entry);
  }

  if (matches.length > 1 || results.length >= RESULT_LIMIT)
    throw new CheckProblem("This place search is ambiguous. Add a region or country after a comma");
  if (matches.length === 0) throw new CheckProblem("Open-Meteo found no exact match for this place");
  const { id, latitude, longitude, timezone, admin1, country, country_code } = matches[0];
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 ||
      !validCoordinate(latitude, 90) || !validCoordinate(longitude, 180))
    throw new CheckProblem("Open-Meteo did not provide valid coordinates for this place");

  const label = [...new Set([matches[0].name, admin1, country || country_code]
    .filter((part): part is string => typeof part === "string" && !!part.trim()).map(cleanText))].join(", ");
  return { id, latitude, longitude, label, ...(typeof timezone === "string" && { timezone }) };
}
