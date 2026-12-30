import { runPlan } from "../../../src/engine/index.ts";
import { validatePlan } from "../../../src/plan/validate.ts";

/** Stand-in: Bundle G adds limits and safety. A plan in; a PlanReport or { error } out. */
export async function POST(request: Request): Promise<Response> {
  const checked = validatePlan(await request.json().catch(() => null));
  if (!checked.ok) return Response.json({ error: checked.problems.join(". ") }, { status: 400 });
  return Response.json(await runPlan(checked.plan));
}
