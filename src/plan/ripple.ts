import { sampleReport } from "../samples/report.ts";
import type { Affected, CheckResult, Plan } from "../types.ts";

/** Stand-in: Bundle D finds the real parts. Keep the name, inputs and output. */
export function findAffected(plan: Plan, _results: CheckResult[]): Affected[] {
  return sampleReport.affected.filter(({ partId }) => plan.parts.some((part) => part.id === partId));
}
