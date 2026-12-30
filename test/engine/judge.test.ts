import assert from "node:assert/strict";
import { test } from "node:test";
import { judge } from "../../src/engine/judge.ts";
import { CheckProblem, type Limit, type Value } from "../../src/types.ts";

const atMost = (value: Value): Limit => ({ op: "<=", value });
const atLeast = (value: Value): Limit => ({ op: ">=", value });
const equals = (value: Value): Limit => ({ op: "=", value });
const statusOf = (limit: Limit, actual: Value) => judge(limit, actual).status;

test("compares with each operator, counting the limit itself as inside", () => {
  assert.equal(statusOf(atLeast(10), 10), "holds");
  assert.equal(statusOf(atLeast(10), 11), "holds");
  assert.equal(statusOf(atLeast(10), 9.9), "broken");
  assert.equal(statusOf(atMost(10), 10), "at_risk");
  assert.equal(statusOf(atMost(10), 10.1), "broken");
  assert.equal(statusOf(equals("ACTIVE"), "ACTIVE"), "holds");
  assert.equal(statusOf(equals("ACTIVE"), "INACTIVE"), "broken");
  assert.equal(statusOf(equals(false), false), "holds");
  assert.equal(statusOf(equals(false), true), "broken");
  assert.equal(statusOf(equals(3), 3), "holds");
});

test("warns from exactly 90% of a positive at-most limit", () => {
  assert.equal(statusOf(atMost(100), 89.99), "holds");
  for (const [actual, limit] of [[90, 100], [8.1, 9], [11.7, 13]])
    assert.equal(statusOf(atMost(limit), actual), "at_risk", `${actual} of ${limit}`);
});

test("never warns for other limits", () => {
  assert.deepEqual(judge(atLeast(100), 100), { status: "holds" });
  assert.deepEqual(judge(equals(100), 100), { status: "holds" });
});

test("rounds limitUsed to 3 decimals but judges the unrounded value", () => {
  assert.deepEqual(judge(atMost(86), 93.5), { status: "broken", limitUsed: 1.087 });
  assert.deepEqual(judge(atMost(1), 0.89996), { status: "holds", limitUsed: 0.9 });
  assert.deepEqual(judge(atMost(1), 1.0001), { status: "broken", limitUsed: 1 });
});

test("uses nothing of the limit for a negative value", () => {
  assert.deepEqual(judge(atMost(10), -5), { status: "holds", limitUsed: 0 });
});

test("has no limitUsed for a limit of zero or less", () => {
  assert.deepEqual(judge(atMost(0), 0), { status: "holds" });
  assert.deepEqual(judge(atMost(0), 2), { status: "broken" });
  assert.deepEqual(judge(atMost(-5), -6), { status: "holds" });
});

test("gives no verdict for values it can't compare", () => {
  const cases: [Limit, Value][] = [
    [atMost(10), NaN],
    [atMost(10), Infinity],
    [atLeast(10), -Infinity],
    [atMost(10), "5"],
    [atLeast(10), true],
    [atMost("10"), 5],
    [atMost(NaN), 5],
    [equals(1), "1"],
    [equals(false), 0],
    [equals(5), NaN],
    [equals(5), Infinity],
    [equals(NaN), NaN],
  ];
  for (const [limit, actual] of cases)
    assert.throws(() => judge(limit, actual), CheckProblem, `${limit.op} ${limit.value} with ${actual}`);
});
