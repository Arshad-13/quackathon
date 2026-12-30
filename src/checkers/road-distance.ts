import { CheckProblem, type Checker } from "../types.ts";
import { cleanText, isObject, placeProblem, resolvePlace } from "./place.ts";

const ROUTE = "graphhopper:get:/route";

export const roadDistance: Checker = {
  type: "road_distance",
  label: "Road distance",
  fields: [
    { name: "from", label: "From", example: "Mumbai" },
    { name: "to", label: "To", example: "Pune, Maharashtra, India" },
  ],
  limit: { kind: "number", label: "Distance in km", op: "<=", example: 180 },
  validate(input) {
    if (placeProblem(input.from)) return "Enter a starting place, with a region or country if needed";
    if (placeProblem(input.to)) return "Enter a destination, with a region or country if needed";
    return undefined;
  },
  async read(input, tools) {
    const problem = roadDistance.validate(input);
    if (problem) throw new CheckProblem(problem);
    const key = (value: string) => value.split(",").map(cleanText).join(",").toLowerCase();
    const origin = resolvePlace(input.from, tools);
    const destination = key(input.from) === key(input.to) ? origin : resolvePlace(input.to, tools);
    const [from, to] = await Promise.all([origin, destination]);
    const matched = `${from.label} → ${to.label}`;
    if (from.id === to.id) {
      if (from.latitude !== to.latitude || from.longitude !== to.longitude)
        throw new CheckProblem("Open-Meteo returned inconsistent coordinates for the same place");
      return {
        actual: 0,
        unit: "km",
        source: { name: "Open-Meteo Geocoding", url: "https://open-meteo.com/en/docs/geocoding-api" },
        matched: `${matched} (same place)`,
      };
    }

    const answer = await tools.use({
      need: "road route between two coordinates by car",
      accept: (routeId) => routeId === ROUTE,
      backupRouteIds: [ROUTE],
      request: { query: {
        point: [from, to].map(({ latitude, longitude }) => `${latitude},${longitude}`),
        profile: "car",
        calc_points: "false",
        instructions: "false",
      } },
    });
    if (!isObject(answer) || "message" in answer || !Array.isArray(answer.paths))
      throw new CheckProblem("GraphHopper did not provide a usable driving route");
    if (answer.paths.length === 0) throw new CheckProblem("GraphHopper found no driving route between these places");
    // The default calculation returns its recommended route first.
    const path: unknown = answer.paths[0];
    if (!isObject(path) || typeof path.distance !== "number" ||
        !Number.isFinite(path.distance) || path.distance <= 0)
      throw new CheckProblem("GraphHopper did not provide a valid driving distance between these places");
    return {
      actual: path.distance / 1000,
      unit: "km",
      source: { name: "GraphHopper", url: "https://www.graphhopper.com/" },
      matched,
    };
  },
};
