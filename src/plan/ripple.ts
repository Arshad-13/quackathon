import type { Affected, CheckResult, Plan } from "../types.ts";

/** The parts that a broken assumption reaches. Only "broken" spreads: the others are not proven wrong. */
export function findAffected(plan: Plan, results: CheckResult[]): Affected[] {
  const broken = new Set(results.filter(({ status }) => status === "broken").map(({ assumptionId }) => assumptionId));
  const dependents = dependentsById(plan);
  const because = new Map<string, string[]>();

  // One walk for each broken assumption, in the plan's order, so the causes come out in that order.
  for (const { id } of plan.assumptions) {
    if (!broken.has(id)) continue;
    for (const partId of reachedFrom(id, dependents)) {
      const causes = because.get(partId);
      if (causes) causes.push(id);
      else because.set(partId, [id]);
    }
  }

  return plan.parts.flatMap(({ id }) => {
    const causes = because.get(id);
    return causes ? [{ partId: id, because: causes }] : [];
  });
}

/** For each id, the parts that depend on it directly. */
function dependentsById(plan: Plan): Map<string, string[]> {
  const dependents = new Map<string, string[]>();
  for (const { id, dependsOn } of plan.parts)
    for (const needed of dependsOn) {
      const list = dependents.get(needed);
      if (list) list.push(id);
      else dependents.set(needed, [id]);
    }
  return dependents;
}

/** Everything reached from one id. A Set visits each id once, so loops between parts end. */
function reachedFrom(start: string, dependents: Map<string, string[]>): Set<string> {
  const reached = new Set<string>();
  const queue = [start];
  // for...of also visits what is pushed while it runs.
  for (const id of queue)
    for (const next of dependents.get(id) ?? [])
      if (!reached.has(next)) {
        reached.add(next);
        queue.push(next);
      }
  return reached;
}
