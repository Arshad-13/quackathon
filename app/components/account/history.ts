import type { HistoryEntry } from "../../../src/accounts/types.ts";
import { validatePlan } from "../../../src/plan/validate.ts";
import type { Plan, PlanReport } from "../../../src/types.ts";

import { compareChecks, type Change } from "../../../src/accounts/compare.ts";
export type { Change } from "../../../src/accounts/compare.ts";
export type Line = { entry: HistoryEntry } & (
  | { kind: "failed" }
  /** No earlier successful check to compare with. */
  | { kind: "first" }
  /** `skipped` counts assumptions that are new or different since that check. */
  | { kind: "compared"; changes: Change[]; compared: number; skipped: number; removed: number }
);

export function compare(now: PlanReport, before: PlanReport) {
  const { changes, ...counts } = compareChecks(now, before);
  return { ...counts, changes: changes.map(({ id, statement, from, to }) => ({ id, statement, from, to })) };
}

/** `history` is newest first. Failed checks are passed over, never counted as a result. */
export function historyLines(history: HistoryEntry[]): Line[] {
  return history.map((entry, i): Line => {
    if (entry.error !== undefined || !entry.report) return { entry, kind: "failed" };
    const before = history.slice(i + 1).find((e) => e.error === undefined && e.report)?.report;
    return before
      ? { entry, kind: "compared", ...compare(entry.report, before) }
      : { entry, kind: "first" };
  });
}

/** The same checks and parts, however the two were formatted or ordered in storage. */
export function samePlan(a: Plan, b: Plan): boolean {
  const x = validatePlan(a),
    y = validatePlan(b);
  return x.ok && y.ok && JSON.stringify(x.plan) === JSON.stringify(y.plan);
}
