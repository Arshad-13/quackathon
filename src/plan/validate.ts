import type { Plan } from "../types.ts";

export type PlanCheck = { ok: true; plan: Plan } | { ok: false; problems: string[] };

/** Stand-in: Bundle D adds the real rules. Keep the name, input and output. */
export function validatePlan(value: unknown): PlanCheck {
  const plan = value as Plan | null;
  if (!Array.isArray(plan?.assumptions) || !Array.isArray(plan.parts))
    return { ok: false, problems: ["This is not a FactLock plan"] };
  return { ok: true, plan };
}
