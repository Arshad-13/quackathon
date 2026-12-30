import type { Plan } from "../types.ts";
import { readPlanFile, writePlanFile } from "./file.ts";

/** How the builder page hands a plan to the results page. Browser only. */
const KEY = "factlock.plan";

export function savePlan(plan: Plan): void {
  localStorage.setItem(KEY, writePlanFile(plan));
}

export function loadPlan(): Plan | undefined {
  const text = localStorage.getItem(KEY);
  const found = text ? readPlanFile(text) : undefined;
  return found?.ok ? found.plan : undefined;
}
