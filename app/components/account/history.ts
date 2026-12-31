import type { HistoryEntry } from "../../../src/accounts/types.ts";
import { validatePlan } from "../../../src/plan/validate.ts";
import type { Assumption, Plan, PlanReport, Status } from "../../../src/types.ts";

export type Change = { id: string; statement: string; from: Status; to: Status };
export type Line = { entry: HistoryEntry } & (
  | { kind: "failed" }
  /** No earlier successful check to compare with. */
  | { kind: "first" }
  /** `skipped` counts assumptions that are new or different since that check. */
  | { kind: "compared"; changes: Change[]; compared: number; skipped: number; removed: number }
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
  const current = now.plan.assumptions.map((a, i) => ({
    id: a.id,
    question: question(a),
    statement: a.statement,
    status: now.results[i].status,
  }));
  type Old = (typeof old)[number];
  const pairs = new Map<number, Old>();
  const left = new Set(old);
  // Each earlier assumption is matched once, so that a removed one is never hidden behind another.
  function match(same: (a: (typeof current)[number], o: Old) => boolean) {
    current.forEach((a, i) => {
      if (pairs.has(i)) return;
      const found = [...left].find((o) => same(a, o));
      if (!found) return;
      pairs.set(i, found);
      left.delete(found);
    });
  }
  match((a, o) => a.id === o.id && a.question === o.question);
  match((a, o) => a.question === o.question);
  // The same assumption with a new input or limit: not removed, but not comparable either.
  match((a, o) => a.id === o.id);
  const changes: Change[] = [];
  let compared = 0;
  current.forEach((a, i) => {
    const earlier = pairs.get(i);
    if (earlier?.question !== a.question) return;
    compared++;
    if (earlier.status !== a.status)
      changes.push({ id: a.id, statement: a.statement, from: earlier.status, to: a.status });
  });
  return { changes, compared, skipped: current.length - compared, removed: left.size };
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
