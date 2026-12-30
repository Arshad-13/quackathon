import type { Plan } from "../types.ts";
import { validatePlan, type PlanCheck } from "./validate.ts";

const MAX_LENGTH = 100_000;

export function readPlanFile(text: string): PlanCheck {
  if (text.length > MAX_LENGTH) return problem("This file is too large to be a FactLock plan");
  if (text.trim() === "") return problem("This file is empty");
  let value: unknown;
  try {
    // Some Windows editors add a byte order mark, which JSON.parse rejects.
    value = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return problem("This is not a FactLock file, or it is damaged");
  }
  return validatePlan(value);
}

export function writePlanFile(plan: Plan): string {
  return `${JSON.stringify(plan, null, 2)}\n`;
}

function problem(message: string): PlanCheck {
  return { ok: false, problems: [message] };
}
