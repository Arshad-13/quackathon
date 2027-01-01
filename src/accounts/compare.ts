import type { Assumption, PlanReport, Status } from "../types.ts";

export type Change = { id: string; statement: string; from: Status; to: Status };

/** Same type, input and limit means the same question, whatever its id or wording. */
function question(a: Assumption): string {
  const input = Object.keys(a.input)
    .sort()
    .map((key) => [key, a.input[key]]);
  return JSON.stringify([a.type, input, a.limit.op, a.limit.value]);
}

export function compareChecks(now: PlanReport, before: PlanReport) {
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
  const changes: (Change & { previousId: string })[] = [];
  let compared = 0;
  current.forEach((a, i) => {
    const earlier = pairs.get(i);
    if (earlier?.question !== a.question) return;
    compared++;
    if (earlier.status !== a.status)
      changes.push({ id: a.id, previousId: earlier.id, statement: a.statement, from: earlier.status, to: a.status });
  });
  return { changes, compared, skipped: current.length - compared, removed: left.size };
}
