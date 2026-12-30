import { findAffected } from "../plan/ripple.ts";
import type { CheckResult, Plan, PlanReport, Source, TraceStep } from "../types.ts";

const PUBLIC_ORIGINS = new Set([
  "https://frankfurter.dev", "https://osv.dev", "https://deps.dev", "https://openalex.org",
  "https://api.gleif.org", "https://open-meteo.com", "https://graphhopper.com", "https://www.graphhopper.com",
]);

const DIAGNOSTICS = new Set([
  "No answer in time",
  "Produck rejected our key",
  "This data source needs to be connected in Produck",
  "The data source is limiting requests right now",
  "The data source has no answer for this",
  "The data source did not accept this input",
  "The data source is having problems",
  "Produck could not be reached",
  "Produck could not finish this request",
  "Search found no route we can use",
  "Search did not answer",
  "Remembered from an earlier search",
  "Search found no route we can use, so we used a tested one",
  "Search did not answer, so we used a tested one",
  "The service was busy",
  "The company register did not answer in time",
  "OpenAlex doesn't say whether this paper is retracted",
  "OpenAlex sent an answer we couldn't read",
  "OpenAlex has no paper with this DOI",
  "OSV and deps.dev disagree about whether this version has vulnerabilities",
  "OSV sent an answer we couldn't read",
  "The deps.dev page took too long",
  "The deps.dev page couldn't be read",
  "Open-Meteo found no exact match for this place",
  "Several places match this name. Add or change the region or country after a comma",
  "Open-Meteo did not provide valid coordinates for this place",
  "Open-Meteo sent a place lookup we couldn't read",
  "Open-Meteo did not identify the place's time zone",
  "Open-Meteo did not provide a complete daily rainfall forecast in millimetres",
  "Open-Meteo returned a forecast in a different time zone",
  "Open-Meteo's forecast doesn't reach that far yet. Try 15 days",
  "Open-Meteo's forecast does not start on the date we asked for",
  "Open-Meteo returned inconsistent coordinates for the same place",
  "GraphHopper did not provide a usable driving route",
  "GraphHopper found no driving route between these places",
  "GraphHopper did not provide a valid driving distance between these places",
  "GLEIF did not provide a complete, readable company search",
  "GLEIF does not report whether this legal entity is active",
  "Too many companies match this name. Enter the full legal name",
  "GLEIF lists more than one legal entity with this exact name",
  "GLEIF has no legal entity with this exact name",
]);

const PUBLIC_QUERY = new Set(["ecosystem", "q", "filter"]);
const ROUTE_ID = /^[a-z0-9-]+:(?:get|post):\/[a-z0-9_./{}-]*$/i;

function publicSource(source: Source | undefined): Source | undefined {
  if (!source) return;
  try {
    const url = new URL(source.url);
    if (!PUBLIC_ORIGINS.has(url.origin) || url.username || url.password || url.hash ||
        [...url.searchParams.keys()].some((key) => !PUBLIC_QUERY.has(key))) return;
    return { name: publicText(source.name, 100), url: source.url === url.origin ? url.origin : url.href };
  } catch {
    return;
  }
}

function publicText(text: string, length: number): string {
  return text.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, length);
}

function publicTrace({ action, need, routeId, outcome, ms, message }: TraceStep): TraceStep {
  const route = routeId && routeId.length <= 160 && ROUTE_ID.test(routeId) ? routeId : undefined;
  return {
    action,
    need: publicText(need, 160), // Checker-supplied descriptions, independent of provider response bodies.
    ...(route && { routeId: route, service: route.split(":")[0] }),
    outcome,
    ms,
    ...(message && DIAGNOSTICS.has(message) && { message }),
  };
}

function publicResult(result: CheckResult, assumptionId: string): CheckResult {
  const { actual, status, unit, matched, limitUsed, checkedAt, trace, reason } = result;
  const base = { assumptionId, status, checkedAt, trace: trace.map(publicTrace) };
  if (status === "unchecked") {
    return { ...base, reason: reason && DIAGNOSTICS.has(reason) ? reason : "The data source could not verify this assumption" };
  }
  return {
    ...base,
    actual: typeof actual === "string" ? publicText(actual, 100) : actual,
    ...(unit && { unit: publicText(unit, 100) }),
    ...(matched && { matched: publicText(matched, 500) }),
    ...(typeof limitUsed === "number" && Number.isFinite(limitUsed) && { limitUsed }),
    source: publicSource(result.source),
  };
}

type RunPlan = (plan: Plan) => Promise<PlanReport>;

/** Run each identical check once and restore one result per original assumption. */
export async function checkReport(plan: Plan, runPlan: RunPlan): Promise<PlanReport> {
  const unique = new Map<string, Plan["assumptions"][number]>();
  const representatives = plan.assumptions.map((assumption) => {
    const { type, input, limit } = assumption;
    const key = JSON.stringify([type, input, limit]);
    const prior = unique.get(key);
    if (prior) return prior.id;
    unique.set(key, assumption);
    return assumption.id;
  });
  const reduced = unique.size < plan.assumptions.length;
  const report = await runPlan(reduced ? { ...plan, assumptions: [...unique.values()], parts: [] } : plan);
  const byId = new Map(report.results.map((result) => [result.assumptionId, result]));
  const results = plan.assumptions.map(({ id }, index) => {
    const result = byId.get(representatives[index]);
    if (!result) throw new Error("Missing verification result");
    return publicResult(result, id);
  });

  return { plan, results, affected: findAffected(plan, results), checkedAt: report.checkedAt };
}
