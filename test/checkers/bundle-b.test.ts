import assert from "node:assert/strict";
import { test } from "node:test";
import { checkers } from "../../src/checkers/index.ts";
import { runChecks, type RunOptions } from "../../src/engine/run.ts";
import { validatePlan } from "../../src/plan/validate.ts";
import { RouterError } from "../../src/router.ts";
import { loadSample } from "../../src/samples/load.ts";
import type { Plan } from "../../src/types.ts";

const mumbai = loadSample("place-mumbai");
const pune = loadSample("place-pune");
const forecast = loadSample("weather");
const route = loadSample("road-distance");
const company = loadSample("company-active");

const plan: Plan = {
  version: 1,
  name: "Bundle B integration",
  parts: [],
  assumptions: [
    { id: "rain", type: "weather", statement: "No rain today", input: { place: "Pune, India", days: "1" },
      limit: { op: "<=", value: 0 } },
    { id: "drive", type: "road_distance", statement: "Drive at most 150 km",
      input: { from: "Mumbai", to: "Pune, India" }, limit: { op: "<=", value: 150 } },
    { id: "supplier", type: "company_status", statement: "Supplier is active",
      input: { name: "Infosys Limited" }, limit: { op: "=", value: "ACTIVE" } },
  ],
};

test("registered Bundle B checkers pass validation and use the engine's verdicts and traces", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T20:00:00Z") });
  const validated = validatePlan(plan);
  assert.ok(validated.ok);
  const routes = [pune.routeId, forecast.routeId, route.routeId, company.routeId];
  const active = company.body as { data: unknown[] };
  const weather = forecast.body as { latitude: number; longitude: number; timezone: string };
  const fakeRouter: RunOptions["router"] = {
    findRoutes: async () => routes.map((routeId) => ({ routeId, service: routeId.split(":")[0] })),
    async call<T>({ routeId, query, idempotent }: Parameters<RunOptions["router"]["call"]>[0]) {
      assert.equal(idempotent, true);
      let body: unknown;
      if (routeId === pune.routeId) body = query?.name === "Pune" ? pune.body : mumbai.body;
      else if (routeId === forecast.routeId) body = {
        ...weather,
        daily_units: { time: "iso8601", rain_sum: "mm", showers_sum: "mm" },
        daily: { time: ["2026-12-30"], rain_sum: [0], showers_sum: [0] },
      };
      else if (routeId === route.routeId) body = route.body;
      else if (routeId === company.routeId) body = {
        data: active.data,
        meta: { pagination: { total: 5, perPage: 5, currentPage: 1, lastPage: 1 } },
      };
      else assert.fail(`Unexpected route ${routeId}`);
      return { routeId, status: 200, body: body as T, truncated: false, attempts: 1 };
    },
  };
  const results = await runChecks(validated.plan, { checkers, router: fakeRouter });
  assert.deepEqual(results.map(({ status }) => status), ["holds", "at_risk", "holds"]);
  assert.deepEqual(results.map(({ trace }) => trace.filter(({ action }) => action === "execute").length), [2, 3, 1]);
  assert.ok(results.every(({ matched, source }) => matched && source));
});

test("provider failures remain unchecked with no actual and no raw error in the report", async () => {
  const fail = "private provider response";
  const fakeRouter: RunOptions["router"] = {
    findRoutes: async () => [],
    async call({ routeId }) {
      throw new RouterError("upstream", routeId, fail, { status: 503 });
    },
  };
  const results = await runChecks(plan, { checkers, router: fakeRouter });
  assert.deepEqual(results.map(({ status }) => status), ["unchecked", "unchecked", "unchecked"]);
  assert.ok(results.every(({ actual, reason }) => actual === undefined && reason === "The data source is having problems"));
  assert.ok(!JSON.stringify(results).includes(fail));
});
