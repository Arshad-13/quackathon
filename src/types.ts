/**
 * The contract between all bundles. Frozen after Phase 0: agree in the team chat before changing it.
 * Safe to import anywhere, including pages that run in the browser.
 */

export const ASSUMPTION_TYPES = [
  "exchange_rate",
  "package_security",
  "paper_status",
  "company_status",
  "weather",
  "road_distance",
] as const;
export type AssumptionType = (typeof ASSUMPTION_TYPES)[number];

export type Value = number | string | boolean;
export type Limit = { op: "<=" | ">=" | "="; value: Value };

export type Assumption = {
  id: string;
  type: AssumptionType;
  /** What the user believes, in words: "$1 costs at most ₹86". */
  statement: string;
  /** One entry for each of the checker's fields: { base: "USD", quote: "INR" }. */
  input: Record<string, string>;
  limit: Limit;
};

/** Something the assumptions support, such as "Budget" or "Site visit". */
export type PlanPart = {
  id: string;
  name: string;
  /** Ids of assumptions or of other parts. */
  dependsOn: string[];
};

export type Plan = {
  version: 1;
  name: string;
  assumptions: Assumption[];
  parts: PlanPart[];
};

/**
 * holds: inside the limit. at_risk: inside, but 90% or more of a positive "<=" limit is used.
 * broken: outside the limit. unchecked: we have no trustworthy value. Never report that as broken.
 */
export type Status = "holds" | "at_risk" | "broken" | "unchecked";

export type Source = { name: string; url: string };

/** One thing Produck did, for the "How Produck did this" panel. */
export type TraceStep = {
  action: "search" | "execute";
  /** What we asked Produck for, in words. */
  need: string;
  service?: string;
  routeId?: string;
  outcome: "ok" | "retry" | "backup" | "failed";
  ms: number;
  /** Why it was retried, replaced or failed. */
  message?: string;
};

export type CheckResult = {
  assumptionId: string;
  status: Status;
  actual?: Value;
  unit?: string;
  /** Share of a positive "<=" limit that is used: 0.95 means 95%. */
  limitUsed?: number;
  source?: Source;
  /** What the source matched, so people can spot a mix-up: "Pune, Maharashtra, India". */
  matched?: string;
  /** Why the status is "unchecked", in plain words. */
  reason?: string;
  /** ISO 8601 time. */
  checkedAt: string;
  trace: TraceStep[];
};

/** A plan part that a broken assumption reaches, directly or through other parts. */
export type Affected = {
  partId: string;
  /** Ids of the broken assumptions. */
  because: string[];
};

export type PlanReport = {
  plan: Plan;
  /** One for each assumption, in the plan's order. */
  results: CheckResult[];
  affected: Affected[];
  checkedAt: string;
};

export type Field = {
  /** The key in Assumption.input. */
  name: string;
  label: string;
  example: string;
  /** Present when only these values are allowed. */
  options?: string[];
};

/** How the builder asks for a limit: a number the user picks, or a condition that is always the same. */
export type LimitInput =
  | { kind: "number"; label: string; op: "<=" | ">="; example: number }
  | { kind: "fixed"; label: string; limit: Limit };

/** Each assumption type is one file in src/checkers that exports one Checker. */
export type Checker = {
  type: AssumptionType;
  label: string;
  fields: Field[];
  limit: LimitInput;
  /** Returns a message for the user when the input is wrong, or undefined when it is fine. */
  validate(input: Record<string, string>): string | undefined;
  /** Gets the live value. Throws a CheckProblem when there is no trustworthy one. */
  read(input: Record<string, string>, tools: Tools): Promise<Reading>;
};

export type Reading = {
  actual: Value;
  unit?: string;
  source: Source;
  matched?: string;
};

/** The engine gives this to a checker. Checkers never talk to Produck directly. */
export type Tools = {
  /** Resolves to the service's answer (its body). Throws a RouterError if every route failed. */
  use(step: Step): Promise<unknown>;
};

/** Steps must only read data, because the engine may repeat them. */
export type Step = {
  /** The words given to Produck search. Describe the need, not the user's sentence. */
  need: string;
  /** Is the route that search found one this checker can read? */
  accept(routeId: string): boolean;
  /** Tested routes to use, in order, when search finds none that fits. */
  backupRouteIds: string[];
  request: {
    pathParams?: Record<string, string>;
    query?: Record<string, string | string[]>;
    body?: unknown;
  };
};

/** A plain reason why a check has no answer. The user sees the message. */
export class CheckProblem extends Error {
  override name = "CheckProblem";
}
