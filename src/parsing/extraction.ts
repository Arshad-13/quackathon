import { checkers } from "../checkers/index.ts";
import { validatePlan } from "../plan/validate.ts";
import type { Plan } from "../types.ts";

export const MAX_PROSE = 4000;
export type PlanPreview = { plan: Plan | null; questions: string[] };

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// Validate grouping before removing separators. Both 140,000 and 1,40,000 are valid.
function amount(raw: unknown): number | undefined {
  if (typeof raw !== "string") return;
  const value = raw.trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(value)) return;
  const [whole, decimals = ""] = value.replaceAll(",", "").split(".");
  const cents = Number(whole + decimals.padEnd(2, "0"));
  if (Number.isSafeInteger(cents) && cents > 0) return cents;
}

function includesAmount(source: string, raw: string) {
  return source.match(/\d[\d,]*(?:\.\d+)?/g)?.some((token) => token.replace(/,$/, "") === raw.trim());
}

function budgetLimit(budget: unknown, input: unknown, source: string) {
  if (!object(budget) || !object(input)) return;
  const { cost, cap, costCurrency, capCurrency } = budget;
  if (typeof cost !== "string" || typeof cap !== "string" ||
      !includesAmount(source, cost) || !includesAmount(source, cap) ||
      typeof costCurrency !== "string" || typeof capCurrency !== "string" ||
      typeof input.base !== "string" || typeof input.quote !== "string" ||
      costCurrency.toUpperCase() !== input.base.toUpperCase() ||
      capCurrency.toUpperCase() !== input.quote.toUpperCase()) return;
  const from = amount(cost), to = amount(cap);
  if (from && to) return { op: "<=", value: to / from };
}

function strictComparison(source: string) {
  // Matching a strict condition to an inclusive check would change the boundary verdict.
  return /(?:^|[^<>=])[<>](?!=)|\b(?:strictly|less than|more than|below|above|under)\s*(?=\d|[$€£₹])|\b(?:less|greater|more) than\b/i
    .test(source.replace(/\b(?:no|not) (?:less than|more than|greater than|below|above|under|over)\b/gi, ""));
}

export function readExtraction(value: unknown, prose: string): PlanPreview {
  if (!object(value) || typeof value.name !== "string" || !value.name.trim() || value.name.trim().length > 100 ||
      !Array.isArray(value.assumptions) || value.assumptions.length > 10 ||
      !Array.isArray(value.parts) || value.parts.length > 10 ||
      !Array.isArray(value.questions) || value.questions.length > 20 ||
      !value.questions.every((q) => typeof q === "string" && q.trim() && q.length <= 300))
    throw new Error("Invalid extraction");
  const name = value.name.trim();
  const questions: string[] = value.questions.map((q: string) => q.trim());
  const assumptions: Plan["assumptions"] = [];
  const omitted = new Set<string>();
  const ids = new Set<string>();
  for (const item of value.assumptions) {
    if (!object(item) || typeof item.id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(item.id) ||
        ids.has(item.id) || typeof item.type !== "string" || !Object.hasOwn(checkers, item.type) ||
        typeof item.source !== "string" || !item.source.trim() || !prose.includes(item.source) ||
        !object(item.input)) throw new Error("Invalid assumption extraction");
    ids.add(item.id);
    const type = item.type as keyof typeof checkers;
    const checker = checkers[type];
    const skip = (message: string) => {
      omitted.add(item.id as string);
      questions.push(`${checker.label}: ${message}`);
    };
    if (checker.limit.kind === "number" && strictComparison(item.source)) {
      skip("This comparison is strict. Would an inclusive limit work for your plan?");
      continue;
    }
    const derived = item.budget !== undefined && type === "exchange_rate";
    const limit = derived ? budgetLimit(item.budget, item.input, item.source) : item.limit;
    if (derived && !limit) {
      skip("What are the exact cost and maximum budget, with a currency for each?");
      continue;
    }
    const statement = derived && object(limit)
      ? `1 ${String(item.input.base)} must cost at most ${limit.value} ${String(item.input.quote)} to stay within budget`
      : item.statement;
    const validated = validatePlan({ version: 1, name, parts: [],
      assumptions: [{ id: item.id, type, statement, input: item.input, limit }] });
    if (!validated.ok) {
      skip(validated.problems.join(". "));
      continue;
    }
    const candidate = validated.plan.assumptions[0];
    const problem = checker.validate(candidate.input);
    if (problem) {
      skip(problem);
      continue;
    }
    assumptions.push(candidate);
  }

  const parts = value.parts.map((part) => {
    if (!object(part) || !Array.isArray(part.dependsOn)) throw new Error("Invalid plan part extraction");
    return { id: part.id, name: part.name, dependsOn: part.dependsOn.filter((id) => !omitted.has(id)) };
  });
  if (assumptions.length === 0) {
    return { plan: null, questions: [...new Set(questions.length ? questions : [
      "Could you add a measurable condition, including what to check and the limit it must meet?",
    ])] };
  }
  const validated = validatePlan({ version: 1, name, assumptions, parts });
  if (!validated.ok) throw new Error("Invalid plan extraction");
  return { plan: validated.plan, questions: [...new Set(questions)] };
}
