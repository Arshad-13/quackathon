import { readPlanFile, writePlanFile } from "../../../src/plan/file.ts";
import { validatePlan } from "../../../src/plan/validate.ts";
import type { Plan, PlanReport } from "../../../src/types.ts";

export const DRAFT_KEY = "factlock.draft";
export const REPORT_KEY = "factlock.report";

const FAILED = "The check couldn't be completed. Try again in a moment.";
const TOO_LONG = "The check took too long. Try again.";
const OFFLINE = "Couldn't reach FactLock. Check your connection and try again.";
const FRESH_MS = 10 * 60_000;
const CLOCK_SKEW_MS = 5 * 60_000;
const STATUSES: unknown[] = ["holds", "at_risk", "broken", "unchecked"];

/** A reason the server wrote for visitors. */
class Refusal extends Error {}

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown) => typeof v === "string";
// Anything else in these places would crash the page when it is drawn.
const isOptionalText = (v: unknown) => v === undefined || isText(v);

function isResult(r: unknown, id: string) {
  return (
    isObject(r) &&
    r.assumptionId === id &&
    STATUSES.includes(r.status) &&
    isText(r.checkedAt) &&
    (r.actual === undefined || ["number", "string", "boolean"].includes(typeof r.actual)) &&
    [r.unit, r.matched, r.reason].every(isOptionalText) &&
    Array.isArray(r.trace) &&
    r.trace.every(
      (step) =>
        isObject(step) && [step.need, step.service, step.routeId, step.message].every(isOptionalText),
    )
  );
}

export function isReport(value: unknown): value is PlanReport {
  if (!isObject(value)) return false;
  const checked = validatePlan(value.plan);
  if (!checked.ok) return false;
  const { assumptions } = value.plan as Plan;
  const { results, affected, checkedAt } = value;
  return (
    Array.isArray(results) &&
    results.length === assumptions.length &&
    assumptions.every((a, i) => isResult(results[i], a.id)) &&
    Array.isArray(affected) &&
    affected.every(
      (item) =>
        isObject(item) && isText(item.partId) && Array.isArray(item.because) && item.because.every(isText),
    ) &&
    typeof checkedAt === "string" &&
    !Number.isNaN(Date.parse(checkedAt))
  );
}

export async function requestReport(plan: Plan, signal: AbortSignal, send = fetch): Promise<PlanReport> {
  const response = await send("/api/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(plan),
    signal,
  });
  // Read as text first, so a lost connection or a timeout isn't mistaken for a bad reply.
  const text = await response.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Refusal(FAILED);
  }
  if (!response.ok) {
    const reason = isObject(data) && typeof data.error === "string" ? data.error : "";
    throw new Refusal(reason.trim() ? reason : FAILED);
  }
  if (!isReport(data)) throw new Refusal(FAILED);
  return data;
}

/** What to tell the visitor. Never the raw text of an unexpected error. */
export function failureText(error: unknown): string {
  if (error instanceof Refusal) return error.message;
  if ((error as Error | undefined)?.name === "TimeoutError") return TOO_LONG;
  if (error instanceof TypeError) return OFFLINE;
  return FAILED;
}

export function storedReport(plan: Plan, report: PlanReport): string {
  return JSON.stringify({ plan: writePlanFile(plan), report });
}

/** The stored report, only if it is for this exact plan, complete and recent. */
export function reusableReport(text: string | null, plan: Plan, now: number): PlanReport | undefined {
  if (!text) return;
  let stored: unknown;
  try {
    stored = JSON.parse(text);
  } catch {
    return;
  }
  if (!isObject(stored) || stored.plan !== writePlanFile(plan) || !isReport(stored.report)) return;
  const age = now - Date.parse(stored.report.checkedAt);
  return age < FRESH_MS && age >= -CLOCK_SKEW_MS ? stored.report : undefined;
}

export function forgetReport(): void {
  try {
    sessionStorage.removeItem(REPORT_KEY);
  } catch {}
}

/** Has the builder's draft moved on from the checked plan? Formatting and trimming don't count. */
export function draftDiffers(draft: string | null, checked: Plan): boolean {
  if (draft === null) return false;
  const now = readPlanFile(draft);
  const then = validatePlan(checked);
  return !now.ok || !then.ok || JSON.stringify(now.plan) !== JSON.stringify(then.plan);
}
