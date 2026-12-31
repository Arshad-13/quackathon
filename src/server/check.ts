import { runPlan } from "../engine/index.ts";
import { loadKey } from "../key.ts";
import type { Plan, PlanReport } from "../types.ts";
import { assertNoKey, createCheckHandler } from "./check-handler.ts";
import { checkReport } from "./check-report.ts";

let key: string | undefined;
let keyRead = false;

function protectedKey() {
  if (!keyRead) {
    keyRead = true;
    try {
      key = loadKey();
    } catch {
      // The engine controls whether an absent key prevents checking.
    }
  }
  return key;
}

// One instance for /api/check and a saved plan's check, so both count against the same limits.
// Next may bundle each route apart, and then each has its own limits, as separate servers do.
export const handleCheck = createCheckHandler(runPlan, { protectedKey });

/** For the daily job: the same checked and filtered report, without the visitor limits. */
export async function safeReport(plan: Plan): Promise<PlanReport> {
  const report = await checkReport(plan, runPlan);
  assertNoKey(JSON.stringify(report), protectedKey());
  return report;
}
