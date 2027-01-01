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
  if (from && to) return { op: "<=", value: roundedDown(to, from) };
}

// Six significant digits, never above the true ratio. Whole-number division avoids float noise.
function roundedDown(top: number, bottom: number): number {
  let n = BigInt(top), d = BigInt(bottom), places = 0;
  for (; n < d * 100_000n; places++) n *= 10n;
  for (; n >= d * 1_000_000n; places--) d *= 10n;
  return Number(`${n / d}e${-places}`);
}

function strictComparison(source: string) {
  // Matching a strict condition to an inclusive check would change the boundary verdict.
  const normalized = source
    .replace(/\b(?:no|not) (?:less than|more than|greater than|below|above|under|over)\b/gi, "")
    .replace(/\b(?:less|greater|more) than or equal to\b/gi, "");
  return /(?:^|[^<>=])[<>](?!=)|\b(?:strictly|less than|more than|below|above|under)\s*(?=\d|[$€£₹])|\b(?:less|greater|more) than\b/i
    .test(normalized);
}

function convertedLimit(type: "weather" | "road_distance", limit: unknown, unit: unknown, source: string) {
  if (!object(limit) || typeof limit.value !== "number") return;
  const factor = type === "weather" ? unit === "in" ? [254n, 1] as const : undefined
    : unit === "mi" ? [1609344n, 6] as const : undefined;
  if (!factor && unit !== (type === "weather" ? "mm" : "km")) return;
  const pattern = type === "weather"
    ? unit === "in" ? /\b(?:inches|inch|in\.)/i : /\b(?:mm|millimet[er]+s?)\b/i
    : unit === "mi" ? /\b(?:mi|miles?)\b/i : /\b(?:km|kilomet[er]+s?)\b/i;
  // Match the original measurement as a pair. A number elsewhere in the quote cannot justify conversion.
  const quantity = new RegExp(`(?<![\\d.])(-?\\d+(?:\\.\\d+)?)\\s*(?:${pattern.source})`, "gi");
  const matched = [...source.matchAll(quantity)].find(([, raw]) => Number(raw) === limit.value);
  if (!matched) return;
  if (!factor) return limit;
  const [coefficient, scale] = factor;
  const [whole, fraction = ""] = matched[1].split(".");
  const value = Number(`${BigInt(whole + fraction) * coefficient}e-${scale + fraction.length}`);
  return { op: limit.op, value };
}

function measurementKey({ type, input }: Plan["assumptions"][number]) {
  return JSON.stringify([type, Object.entries(input).map(([key, value]) => [
    key, value.toLowerCase().replace(/\s*,\s*/g, ","),
  ])]);
}

function omitConflicts(assumptions: Plan["assumptions"], omitted: Set<string>, questions: string[]) {
  const byMeasurement = new Map<string, Plan["assumptions"]>();
  for (const item of assumptions) {
    if (typeof item.limit.value !== "number" || (item.limit.op !== "<=" && item.limit.op !== ">=")) continue;
    const key = measurementKey(item);
    const group = byMeasurement.get(key) ?? [];
    group.push(item);
    byMeasurement.set(key, group);
  }
  for (const group of byMeasurement.values()) {
    const upper = Math.min(...group.filter((item) => item.limit.op === "<=").map((item) => Number(item.limit.value)));
    const lower = Math.max(...group.filter((item) => item.limit.op === ">=").map((item) => Number(item.limit.value)));
    if (lower <= upper) continue;
    for (const { id } of group) omitted.add(id);
    questions.push(`${checkers[group[0].type].label}: The limits conflict. Which bound applies to ${Object.values(group[0].input).join(", ")}?`);
  }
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
    const derived = item.budget != null && type === "exchange_rate";
    let limit = derived ? budgetLimit(item.budget, item.input, item.source) : item.limit;
    if (derived && !limit) {
      skip("What are the exact cost and maximum budget, with a currency for each?");
      continue;
    }
    if ((type === "weather" || type === "road_distance") && item.unit != null) {
      limit = convertedLimit(type, limit, item.unit, item.source);
      if (!limit) {
        skip("What is the exact threshold and its unit?");
        continue;
      }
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

  omitConflicts(assumptions, omitted, questions);
  const accepted = assumptions.filter(({ id }) => !omitted.has(id));
  const parts = value.parts.map((part) => {
    if (!object(part) || !Array.isArray(part.dependsOn)) throw new Error("Invalid plan part extraction");
    return { id: part.id, name: part.name, dependsOn: part.dependsOn.filter((id) => !omitted.has(id)) };
  });
  if (accepted.length === 0) {
    return { plan: null, questions: [...new Set(questions.length ? questions : [
      "Could you add a measurable condition, including what to check and the limit it must meet?",
    ])] };
  }
  const validated = validatePlan({ version: 1, name, assumptions: accepted, parts });
  if (!validated.ok) throw new Error("Invalid plan extraction");
  return { plan: validated.plan, questions: [...new Set(questions)] };
}
