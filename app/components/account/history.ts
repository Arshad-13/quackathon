import type { HistoryEntry } from "../../../src/accounts/types.ts";
import { validatePlan } from "../../../src/plan/validate.ts";
import type { Assumption, Plan, PlanReport, Status } from "../../../src/types.ts";

export type Change = { id: string; statement: string; from: Status; to: Status };
export type Line = { entry: HistoryEntry } & (
  | { kind: "failed" }
  /** No earlier successful check to compare with. */
  | { kind: "first" }
  /** `skipped` counts assumptions that are new or different since that check. */
  | { kind: "compared"; changes: Change[]; compared: number; skipped: number }
);

/** Same type, input and limit means the same question, whatever its id or wording. */
function question(a: Assumption): string {
  const input = Object.keys(a.input)
    .sort()
    .map((key) => [key, a.input[key]]);
  return JSON.stringify([a.type, input, a.limit.op, a.limit.value]);
}

export function compare(now: PlanReport, before: PlanReport) {
  const old = before.plan.assumptions.map((a, i) => ({
    id: a.id,
    question: question(a),
    status: before.results[i].status,
  }));
  const changes: Change[] = [];
  let compared = 0;
  now.plan.assumptions.forEach((a, i) => {
    const key = question(a);
    const same = old.filter((o) => o.question === key);
    const match = same.find((o) => o.id === a.id) ?? same[0];
    if (!match) return;
    compared++;
    const to = now.results[i].status;
    if (match.status !== to) changes.push({ id: a.id, statement: a.statement, from: match.status, to });
  });
  return { changes, compared, skipped: now.plan.assumptions.length - compared };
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
