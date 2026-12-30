import { checkers } from "../checkers/index.ts";
import {
  ASSUMPTION_TYPES,
  type Assumption,
  type AssumptionType,
  type Checker,
  type Limit,
  type Plan,
  type PlanPart,
} from "../types.ts";

export type PlanCheck = { ok: true; plan: Plan } | { ok: false; problems: string[] };

const NOT_A_PLAN = "This is not a FactLock plan";
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const MAX_PROBLEMS = 20;

type Obj = Record<string, unknown>;
type Report = (problem: string) => void;

/** The value may come from a stranger, so nothing about it is trusted and this never throws. */
export function validatePlan(value: unknown): PlanCheck {
  try {
    return check(value);
  } catch {
    // Only a booby-trapped object (a throwing getter or proxy) can get here.
    return { ok: false, problems: [NOT_A_PLAN] };
  }
}

function check(value: unknown): PlanCheck {
  if (!isObject(value) || !Array.isArray(value.assumptions) || !Array.isArray(value.parts))
    return { ok: false, problems: [NOT_A_PLAN] };
  if (value.version !== 1) return { ok: false, problems: ["This plan was made for another version of FactLock"] };

  const problems: string[] = [];
  const report: Report = (problem) => {
    if (problems.length < MAX_PROBLEMS) problems.push(problem);
  };

  const name = readText(value.name, 100);
  if (name === undefined) report("The plan needs a name of 1 to 100 characters");

  // A list that is too long is not walked, so a huge one costs nothing.
  const rawAssumptions = value.assumptions.length <= 10 ? value.assumptions : [];
  const rawParts = value.parts.length <= 10 ? value.parts : [];
  if (value.assumptions.length === 0) report("Add at least one assumption");
  if (value.assumptions.length > 10) report("A plan can have at most 10 assumptions");
  if (value.parts.length > 10) report("A plan can have at most 10 parts");

  // Collected first, because a part may depend on one that comes later.
  const known = new Set<unknown>([...rawAssumptions, ...rawParts].map((item) => (isObject(item) ? item.id : undefined)));
  const allListed = value.assumptions.length <= 10 && value.parts.length <= 10;
  const used = new Set<string>();

  const assumptions: Assumption[] = [];
  for (const [index, item] of rawAssumptions.entries()) {
    const where = place("Assumption", index, isObject(item) ? item.statement : undefined);
    const found = checkAssumption(item, where, used, report);
    if (found) assumptions.push(found);
  }
  const parts: PlanPart[] = [];
  for (const [index, item] of rawParts.entries()) {
    const where = place("Part", index, isObject(item) ? item.name : undefined);
    const found = checkPart(item, where, used, allListed ? known : undefined, report);
    if (found) parts.push(found);
  }

  if (problems.length > 0 || name === undefined) return { ok: false, problems };
  return { ok: true, plan: { version: 1, name, assumptions, parts } };
}

function checkAssumption(item: unknown, where: string, used: Set<string>, report: Report): Assumption | undefined {
  if (!isObject(item)) return void report(`${where}: this is not an assumption`);
  const id = checkId(item.id, where, used, report);
  const statement = readText(item.statement, 200);
  if (statement === undefined) report(`${where}: write what you believe, in 1 to 200 characters`);

  // Looked up in the list, so that names such as "constructor" are not mistaken for a type.
  const type = ASSUMPTION_TYPES.find((known) => known === item.type);
  if (!type) return void report(`${where}: this kind of check is not known`);
  const input = checkInput(item.input, type, where, report);
  const limit = checkLimit(item.limit, checkers[type], where, report);

  if (id === undefined || statement === undefined || !input || !limit) return undefined;
  return { id, type, statement, input, limit };
}

function checkInput(raw: unknown, type: AssumptionType, where: string, report: Report) {
  if (!isObject(raw)) return void report(`${where}: the details to check are missing`);
  const { fields } = checkers[type];
  let good = true;
  const fail = (problem: string) => {
    good = false;
    report(`${where}: ${problem}`);
  };

  const input: Record<string, string> = {};
  for (const { name, label, options } of fields) {
    const text = Object.hasOwn(raw, name) ? raw[name] : undefined;
    const trimmed = typeof text === "string" ? text.trim() : "";
    if (trimmed === "") fail(`fill in "${label}"`);
    else if (trimmed.length > 200) fail(`make "${label}" 200 characters or shorter`);
    else if (!options) input[name] = trimmed;
    else {
      // The checkers accept any letter case, so we do too, and keep the official spelling.
      const option = options.find((known) => known.toLowerCase() === trimmed.toLowerCase());
      if (option === undefined) fail(`"${label}" must be one of ${options.join(", ")}`);
      else input[name] = option;
    }
  }
  for (const key of Object.keys(raw))
    if (!fields.some(({ name }) => name === key)) fail(`"${shorten(key)}" is not used by this kind of check`);

  return good ? input : undefined;
}

function checkLimit(raw: unknown, checker: Checker, where: string, report: Report): Limit | undefined {
  const wanted = checker.limit;
  const { op, value } = isObject(raw) ? raw : ({} as Obj);
  if (wanted.kind === "fixed") {
    if (op === wanted.limit.op && value === wanted.limit.value) return { ...wanted.limit };
    return void report(`${where}: the condition must be "${wanted.label}"`);
  }
  if ((op === "<=" || op === ">=") && typeof value === "number" && Number.isFinite(value)) return { op, value };
  report(`${where}: enter a number for "${wanted.label}", as "at most" or "at least"`);
  return undefined;
}

/** `known` is missing when a list was too long to read, so links can't be judged. */
function checkPart(
  item: unknown,
  where: string,
  used: Set<string>,
  known: Set<unknown> | undefined,
  report: Report,
): PlanPart | undefined {
  if (!isObject(item)) return void report(`${where}: this is not a part of a plan`);
  const id = checkId(item.id, where, used, report);
  const name = readText(item.name, 100);
  if (name === undefined) report(`${where}: give it a name of 1 to 100 characters`);
  const dependsOn = checkLinks(item.dependsOn, item.id, where, known, report);

  if (id === undefined || name === undefined || !dependsOn) return undefined;
  return { id, name, dependsOn };
}

function checkLinks(
  raw: unknown,
  ownId: unknown,
  where: string,
  known: Set<unknown> | undefined,
  report: Report,
): string[] | undefined {
  if (!Array.isArray(raw)) return void report(`${where}: the list of what it depends on is missing`);
  if (raw.length > 20) return void report(`${where}: it can depend on at most 20 things`);
  const links = new Set<string>();
  let good = true;
  const fail = (problem: string) => {
    good = false;
    report(`${where}: ${problem}`);
  };
  for (const link of raw) {
    if (typeof link !== "string" || !ID.test(link)) fail("one of the things it depends on is not valid");
    else if (links.has(link)) fail(`it lists "${link}" twice`);
    else if (link === ownId) fail("it cannot depend on itself");
    else if (known && !known.has(link)) fail(`it depends on "${link}", which is not in this plan`);
    else links.add(link);
  }
  return good ? [...links] : undefined;
}

function checkId(id: unknown, where: string, used: Set<string>, report: Report): string | undefined {
  if (typeof id !== "string" || !ID.test(id))
    return void report(`${where}: its id must be 1 to 40 letters, numbers, "-" or "_"`);
  if (used.has(id)) return void report(`${where}: the id "${id}" is used more than once`);
  used.add(id);
  return id;
}

function isObject(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The trimmed text, or undefined when it is not text of 1 to `max` characters. */
function readText(value: unknown, max: number): string | undefined {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length >= 1 && text.length <= max ? text : undefined;
}

/** "Assumption 2 ("lodash is safe")", so people can find it. */
function place(kind: string, index: number, title: unknown): string {
  const text = typeof title === "string" ? shorten(title) : "";
  return text ? `${kind} ${index + 1} ("${text}")` : `${kind} ${index + 1}`;
}

function shorten(text: string): string {
  const flat = text.trim().replace(/\s+/g, " ");
  return flat.length > 40 ? `${flat.slice(0, 40)}…` : flat;
}
