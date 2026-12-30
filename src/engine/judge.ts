import { CheckProblem, type Limit, type Status, type Value } from "../types.ts";

const AT_RISK_FROM = 0.9;
// Division can land a hair under an exact share: 8.1 / 9 gives 0.8999999999999999.
const ROUNDING = 1e-9;

export type Verdict = { status: Exclude<Status, "unchecked">; limitUsed?: number };

/** Compares a live value with its limit. Throws a CheckProblem when the two can't be compared. */
export function judge({ op, value: limit }: Limit, actual: Value): Verdict {
  const unusable = (value: Value) => typeof value === "number" && !Number.isFinite(value);
  if (op === "=") {
    if (typeof actual !== typeof limit || unusable(actual) || unusable(limit))
      throw new CheckProblem("The answer can't be compared with the limit");
    return { status: actual === limit ? "holds" : "broken" };
  }
  if (!Number.isFinite(actual) || !Number.isFinite(limit))
    throw new CheckProblem("The answer can't be compared with the limit");
  const [value, bound] = [actual as number, limit as number];
  const inside = op === "<=" ? value <= bound : value >= bound;
  if (op === ">=" || bound <= 0) return { status: inside ? "holds" : "broken" };
  const used = Math.max(0, value / bound);
  return {
    status: !inside ? "broken" : used >= AT_RISK_FROM - ROUNDING ? "at_risk" : "holds",
    limitUsed: Math.round(used * 1000) / 1000,
  };
}
