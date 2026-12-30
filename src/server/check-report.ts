import { findAffected } from "../plan/ripple.ts";
import type { CheckResult, Plan, PlanReport, Source, TraceStep } from "../types.ts";

const PUBLIC_ORIGINS = new Set([
  "https://frankfurter.dev", "https://osv.dev", "https://deps.dev", "https://openalex.org",
  "https://api.gleif.org", "https://open-meteo.com", "https://graphhopper.com", "https://www.graphhopper.com",
]);

// The engine writes every reason and trace message itself and never copies provider text into them
// (see explain() in ../engine/run.ts), so they are safe to show. Only their size and characters are limited.
const MESSAGE_LENGTH = 300;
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
    ...(message && { message: publicText(message, MESSAGE_LENGTH) }),
  };
}

function publicResult(result: CheckResult, assumptionId: string): CheckResult {
  const { actual, status, unit, matched, limitUsed, checkedAt, trace, reason } = result;
  const base = { assumptionId, status, checkedAt, trace: trace.map(publicTrace) };
  if (status === "unchecked") {
    const shown = reason ? publicText(reason, MESSAGE_LENGTH) : "The data source could not verify this assumption";
    return { ...base, reason: shown };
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
