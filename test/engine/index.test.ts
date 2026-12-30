import assert from "node:assert/strict";
import { test } from "node:test";
import { runPlan } from "../../src/engine/index.ts";
import type { RunOptions } from "../../src/engine/run.ts";
import { RouterError } from "../../src/router.ts";
import { loadSample } from "../../src/samples/load.ts";
import { samplePlan } from "../../src/samples/plan.ts";

const rate = loadSample("exchange-rate");
const sampleDate = (rate.body as { date: string }).date;

// The saved deps.dev page is about another package. lodash has vulnerabilities, which prove it exists.
const saved = [rate, loadSample("package-vulnerable"), loadSample("package-exists"), loadSample("paper-ok")];
const bodies = new Map(saved.map(({ routeId, body }) => [routeId, body]));

/** A made-up router: search finds nothing, so each checker's tested route answers with a saved sample. */
const router: RunOptions["router"] = {
  findRoutes: async () => [],
  async call<T>({ routeId }: { routeId: string }) {
    if (!bodies.has(routeId)) throw new RouterError("upstream", routeId, "No sample", { status: 503 });
    return { routeId, status: 200, body: bodies.get(routeId) as T, truncated: false, attempts: 1 };
  },
};

test("runPlan checks a plan with the real checkers and marks what is affected", async (t) => {
  // The day the rate was saved, so that it stays recent.
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(sampleDate) });
  const { results, affected, checkedAt } = await runPlan(samplePlan, router);

  assert.deepEqual(results.map(({ assumptionId }) => assumptionId), samplePlan.assumptions.map(({ id }) => id));
  const status = Object.fromEntries(results.map((result) => [result.assumptionId, result.status]));
  assert.deepEqual([status.dollar, status.lodash, status.study], ["broken", "broken", "holds"]);

  // Other assumptions may add causes of their own, so only these three are compared.
  const known = ["dollar", "lodash", "study"];
  assert.deepEqual(
    affected.map(({ partId, because }) => [partId, because.filter((id) => known.includes(id))]),
    [
      ["budget", ["dollar"]],
      ["analysis", ["lodash"]],
      ["visit", ["dollar"]],
    ],
  );
  assert.equal(checkedAt, new Date(sampleDate).toISOString());
});

// The default router is a default parameter, so it, and the key, are only asked for when none is given.
test("runPlan needs no key when it is given a router", async () => {
  const key = process.env.PRODUCK_API_KEY;
  delete process.env.PRODUCK_API_KEY;
  try {
    const { results } = await runPlan(samplePlan, router);
    assert.equal(results.length, samplePlan.assumptions.length);
  } finally {
    if (key !== undefined) process.env.PRODUCK_API_KEY = key;
  }
});
