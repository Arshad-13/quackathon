import type { Plan } from "../types.ts";
import { validatePlan, type PlanCheck } from "./validate.ts";

/** Stand-in: Bundle D improves the messages. Keep the names, inputs and outputs. */
export function readPlanFile(text: string): PlanCheck {
  try {
    return validatePlan(JSON.parse(text));
  } catch {
    return { ok: false, problems: ["This file is not valid JSON"] };
  }
}

export function writePlanFile(plan: Plan): string {
  return `${JSON.stringify(plan, null, 2)}\n`;
}
