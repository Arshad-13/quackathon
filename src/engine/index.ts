import { findAffected } from "../plan/ripple.ts";
import { sampleReport } from "../samples/report.ts";
import type { Plan, PlanReport } from "../types.ts";

/**
 * Stand-in: gives each assumption the sample result of its type. Phase 2 connects the real engine.
 * Server only, because the real engine uses our Produck key.
 */
export async function runPlan(plan: Plan): Promise<PlanReport> {
  const results = plan.assumptions.map((assumption) => {
    const twin = sampleReport.plan.assumptions.find(({ type }) => type === assumption.type);
    const result = sampleReport.results.find(({ assumptionId }) => assumptionId === twin?.id);
    if (!result) throw new Error(`No sample for ${assumption.type}`);
    return { ...result, assumptionId: assumption.id };
  });
  return { plan, results, affected: findAffected(plan, results), checkedAt: sampleReport.checkedAt };
}
