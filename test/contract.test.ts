import assert from "node:assert/strict";
import { test } from "node:test";
import { checkers } from "../src/checkers/index.ts";
import { runPlan } from "../src/engine/index.ts";
import { readPlanFile, writePlanFile } from "../src/plan/file.ts";
import { RouterError } from "../src/router.ts";
import { loadSample } from "../src/samples/load.ts";
import { samplePlan } from "../src/samples/plan.ts";
import { sampleReport } from "../src/samples/report.ts";
import { ASSUMPTION_TYPES } from "../src/types.ts";

const sorted = (values: Iterable<string>) => [...new Set(values)].sort();

test("there is one checker for each assumption type", () => {
  assert.deepEqual(sorted(Object.keys(checkers)), sorted(ASSUMPTION_TYPES));
  for (const type of ASSUMPTION_TYPES) assert.equal(checkers[type].type, type);
});

test("the sample plan uses every type, with the fields its checker asks for", () => {
  assert.deepEqual(sorted(samplePlan.assumptions.map(({ type }) => type)), sorted(ASSUMPTION_TYPES));
  for (const { type, input } of samplePlan.assumptions)
    assert.deepEqual(sorted(Object.keys(input)), sorted(checkers[type].fields.map(({ name }) => name)));
});

test("plan parts only depend on things in the plan", () => {
  const ids = [...samplePlan.assumptions, ...samplePlan.parts].map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  for (const { dependsOn } of samplePlan.parts) for (const id of dependsOn) assert.ok(ids.includes(id), id);
});

test("the sample report answers the sample plan and shows every status and outcome", () => {
  const { results } = sampleReport;
  assert.deepEqual(results.map(({ assumptionId }) => assumptionId), samplePlan.assumptions.map(({ id }) => id));
  assert.deepEqual(sorted(results.map(({ status }) => status)), ["at_risk", "broken", "holds", "unchecked"]);
  const outcomes = results.flatMap(({ trace }) => trace.map(({ outcome }) => outcome));
  assert.deepEqual(sorted(outcomes), ["backup", "failed", "ok", "retry"]);
  for (const { status, reason, source } of results)
    assert.ok(status === "unchecked" ? reason && !source : source && !reason);
});

test("a plan survives being saved and opened", () => {
  assert.deepEqual(readPlanFile(writePlanFile(samplePlan)), { ok: true, plan: samplePlan });
});

test("runPlan gives a report that keeps the contract", async () => {
  // Every service is down, so the test stays offline.
  const router: Parameters<typeof runPlan>[1] = {
    findRoutes: async () => [],
    call: async ({ routeId }) => {
      throw new RouterError("upstream", routeId, "Down", { status: 503 });
    },
  };
  const { plan, results, checkedAt } = await runPlan(samplePlan, router);
  assert.deepEqual(plan, samplePlan);
  assert.deepEqual(results.map(({ assumptionId }) => assumptionId), samplePlan.assumptions.map(({ id }) => id));
  for (const { status } of results) assert.ok(["holds", "at_risk", "broken", "unchecked"].includes(status));
  for (const time of [checkedAt, ...results.map((result) => result.checkedAt)])
    assert.equal(new Date(time).toISOString(), time);
});

test("saved API answers can be loaded", () => {
  assert.equal(typeof (loadSample("exchange-rate").body as { rate: unknown }).rate, "number");
});
