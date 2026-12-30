import assert from "node:assert/strict";
import { test } from "node:test";
import { findAffected } from "../../src/plan/ripple.ts";
import { samplePlan } from "../../src/samples/plan.ts";
import { sampleReport } from "../../src/samples/report.ts";
import type { CheckResult, Plan, Status } from "../../src/types.ts";

/** A plan with assumptions "a" and "b", and the given parts and what each depends on. */
function plan(parts: Record<string, string[]>): Plan {
  return {
    ...samplePlan,
    assumptions: ["a", "b"].map((id) => ({ ...samplePlan.assumptions[0]!, id })),
    parts: Object.entries(parts).map(([id, dependsOn]) => ({ id, name: id, dependsOn })),
  };
}

function results(statuses: Record<string, Status>): CheckResult[] {
  return Object.entries(statuses).map(([assumptionId, status]) => ({ assumptionId, status, checkedAt: "", trace: [] }));
}

const aBroken = results({ a: "broken", b: "holds" });

test("the sample report's parts are found", () => {
  assert.deepEqual(findAffected(samplePlan, sampleReport.results), sampleReport.affected);
});

test("direct, indirect and deep chains, with unaffected parts left out", () => {
  const found = findAffected(plan({ far: ["mid"], mid: ["near"], near: ["a"], other: ["b"], none: [] }), aBroken);
  assert.deepEqual(found, ["far", "mid", "near"].map((partId) => ({ partId, because: ["a"] })));
});

test("a very long chain does not overflow", () => {
  const parts: Record<string, string[]> = {};
  for (let i = 0; i < 20_000; i++) parts[`p${i}`] = [i === 0 ? "a" : `p${i - 1}`];
  assert.equal(findAffected(plan(parts), aBroken).length, 20_000);
});

test("two causes are listed once each, in the plan's order", () => {
  const found = findAffected(plan({ both: ["b", "x", "a"], x: ["a"] }), results({ b: "broken", a: "broken" }));
  assert.deepEqual(found, [{ partId: "both", because: ["a", "b"] }, { partId: "x", because: ["a"] }]);
});

test("loops end, with or without a broken cause", () => {
  const loop = plan({ one: ["two", "a"], two: ["three"], three: ["one"] });
  assert.deepEqual(findAffected(loop, aBroken).map(({ partId }) => partId), ["one", "two", "three"]);
  assert.deepEqual(findAffected(loop, results({ a: "holds", b: "broken" })), []);
});

test("only broken spreads", () => {
  const parts = plan({ x: ["a"], y: ["b"] });
  assert.deepEqual(findAffected(parts, results({ a: "at_risk", b: "unchecked" })), []);
  assert.deepEqual(findAffected(parts, results({ a: "holds" })), []);
  assert.deepEqual(findAffected(parts, []), []);
});

test("the plan and results are not changed", () => {
  const before = plan({ one: ["a", "two"], two: ["one"] });
  const input = structuredClone(before);
  const checks = structuredClone(aBroken);
  findAffected(input, checks);
  assert.deepEqual(input, before);
  assert.deepEqual(checks, aBroken);
});
