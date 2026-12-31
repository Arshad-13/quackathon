import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, historyLines, samePlan } from "../../app/components/account/history.ts";
import type { HistoryEntry } from "../../src/accounts/types.ts";
import type { PlanReport, Status } from "../../src/types.ts";
import { sampleReport } from "../../src/samples/report.ts";

const copy = () => structuredClone(sampleReport) as PlanReport;
function report(status: Status, edit?: (r: PlanReport) => void) {
  const made = copy();
  made.results[0].status = status;
  edit?.(made);
  return made;
}
const ok = (id: string, r: PlanReport): HistoryEntry => ({
  id,
  checkedAt: r.checkedAt,
  trigger: "daily",
  report: r,
});
const bad = (id: string): HistoryEntry => ({
  id,
  checkedAt: sampleReport.checkedAt,
  trigger: "daily",
  error: "The check failed",
});
const total = sampleReport.results.length;
const first = sampleReport.plan.assumptions[0];
const moved = (from: Status, to: Status) => [{ id: first.id, statement: first.statement, from, to }];

test("a change of status is listed, and no change is an empty list", () => {
  assert.deepEqual(compare(report("broken"), report("holds")), {
    changes: moved("holds", "broken"),
    compared: total,
    skipped: 0,
    removed: 0,
  });
  assert.deepEqual(compare(report("holds"), report("holds")).changes, []);
});

test("Couldn't check stays Couldn't check, never Broken", () => {
  assert.deepEqual(compare(report("unchecked"), report("holds")).changes, moved("holds", "unchecked"));
  assert.deepEqual(compare(report("unchecked"), report("unchecked")).changes, []);
  assert.deepEqual(compare(report("broken"), report("unchecked")).changes, moved("unchecked", "broken"));
});

test("only the same type, input and limit are compared", () => {
  const edits: ((r: PlanReport) => void)[] = [
    (r) => (r.plan.assumptions[0].limit.value = 999),
    (r) => (r.plan.assumptions[0].input[Object.keys(first.input)[0]] = "EUR"),
    (r) => (r.plan.assumptions[0].type = "weather"),
  ];
  for (const edit of edits) {
    const found = compare(report("broken", edit), report("holds"));
    assert.deepEqual(found, { changes: [], compared: total - 1, skipped: 1, removed: 0 });
  }
});

test("order, wording and ids don't decide what is the same", () => {
  const before = report("holds", (r) => {
    r.plan.assumptions[0].id = "old-id";
    r.plan.assumptions[0].statement = "Other words";
    r.plan.assumptions[0].input = Object.fromEntries(Object.entries(first.input).reverse());
    r.plan.assumptions.reverse();
    r.results.reverse();
  });
  assert.deepEqual(compare(report("broken"), before).changes, moved("holds", "broken"));
});

test("failed checks are passed over and never treated as a result", () => {
  const lines = historyLines([
    ok("3", report("broken")),
    bad("2"),
    bad("x"),
    ok("1", report("holds")),
  ]);
  assert.deepEqual(
    lines.map((l) => l.kind),
    ["compared", "failed", "failed", "first"],
  );
  assert.deepEqual(lines[0].kind === "compared" && lines[0].changes, moved("holds", "broken"));
});

test("the oldest success, and one after only failures, have nothing to compare with", () => {
  assert.deepEqual(historyLines([]), []);
  assert.deepEqual(
    historyLines([ok("2", report("holds")), bad("1")]).map((l) => l.kind),
    ["first", "failed"],
  );
});

test("the same plan is the same however storage ordered its keys", () => {
  const reordered = JSON.parse(JSON.stringify(sampleReport.plan), (_, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v,
  );
  assert.equal(samePlan(reordered, sampleReport.plan), true);
  const edited = copy().plan;
  edited.assumptions[0].limit.value = 999;
  assert.equal(samePlan(edited, sampleReport.plan), false);
});

test("a removed assumption is counted, even a broken one or a twin of another", () => {
  const without = report("holds", (r) => {
    r.plan.assumptions.shift();
    r.results.shift();
  });
  assert.deepEqual(compare(without, report("broken")), {
    changes: [],
    compared: total - 1,
    skipped: 0,
    removed: 1,
  });
  const twins = report("broken", (r) => {
    r.plan.assumptions.push({ ...r.plan.assumptions[0], id: "twin" });
    r.results.push({ ...r.results[0], assumptionId: "twin", status: "holds" });
  });
  assert.equal(compare(report("holds"), twins).removed, 1);
});
