import assert from "node:assert/strict";
import { test } from "node:test";
import { RouterError } from "../../src/router.ts";
import { samplePlan } from "../../src/samples/plan.ts";
import { sampleReport } from "../../src/samples/report.ts";
import { rateLimit } from "../../src/server/check-limits.ts";
import { createCheckHandler } from "../../src/server/check-handler.ts";
import type { Plan, PlanReport } from "../../src/types.ts";

const origin = "https://app.example";
const env = { NODE_ENV: "production", FACTLOCK_ORIGINS: origin, VERCEL: "1" };
const time = sampleReport.checkedAt;
const plan: Plan = { version: 1, name: "Plan", assumptions: [samplePlan.assumptions[0]], parts: [] };

function request(value: unknown = plan, headers: HeadersInit = {}, raw?: string) {
  const combined = new Headers({ origin, "content-type": "application/json" });
  new Headers(headers).forEach((value, key) => combined.set(key, value));
  return new Request(`${origin}/api/check`, { method: "POST", headers: combined, body: raw ?? JSON.stringify(value) });
}

function report(input: Plan, actual = 88): PlanReport {
  return {
    plan: input, checkedAt: time, affected: [],
    results: input.assumptions.map(({ id, limit }) => ({
      assumptionId: id, actual, status: actual <= Number(limit.value) ? "holds" : "broken", checkedAt: time, trace: [],
    })),
  };
}

test("returns the PlanReport contract for all six types and preserves partial results", async () => {
  const api = createCheckHandler(async (input) => ({ ...sampleReport, plan: input }), { env });
  const response = await api(request(samplePlan));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), sampleReport);
});

test("enforces method, origin, media type, and malformed JSON handling before execution", async () => {
  const api = createCheckHandler(async () => assert.fail("engine was called"), { env });
  const method = await api(new Request(`${origin}/api/check`, { method: "OPTIONS" }));
  assert.equal(method.status, 405);
  assert.equal(method.headers.get("allow"), "POST");
  assert.equal(method.headers.get("access-control-allow-origin"), null);
  for (const [input, status] of [
    [request(plan, { origin: "https://attacker.example" }), 403],
    [request(plan, { "content-type": "text/json" }), 415],
    [request(plan, {}, '{"a":'), 400],
    [request(plan, {}, "  "), 400],
    [request(plan, {}, " ".repeat(32 * 1024 + 1)), 413],
  ] as const) {
    const response = await api(input);
    assert.equal(response.status, status);
    assert.equal(typeof (await response.json()).error, "string");
  }
});

test("applies shared plan validation to malformed structures and accepts special identifier words", async () => {
  const api = createCheckHandler(async (input) => report(input), { env });
  const [assumption] = plan.assumptions;
  for (const invalid of [
    null, [], {}, { ...plan, name: 1 }, { ...plan, name: "x".repeat(101) },
    { ...plan, assumptions: [assumption, assumption] },
    { ...plan, assumptions: [{ ...assumption, type: "constructor" }] },
    { ...plan, assumptions: [{ ...assumption, input: JSON.parse('{"base":"USD","quote":"INR","__proto__":{}}') }] },
    { ...plan, assumptions: [{ ...assumption, input: { base: "X".repeat(201), quote: "INR" } }] },
    { ...plan, assumptions: [{ ...assumption, limit: { op: "<=", value: "100" } }] },
  ]) assert.equal((await api(request(invalid))).status, 400);
  const infinite = JSON.stringify(plan).replace(/"value":\d+(?:\.\d+)?/, '"value":1e999');
  assert.equal((await api(request(plan, {}, infinite))).status, 400);
  const special: Plan = { ...plan, assumptions: [{ ...assumption, id: "constructor" }],
    parts: [{ id: "__proto__", name: "Stage", dependsOn: ["constructor"] },
      { id: "prototype", name: "Next", dependsOn: ["__proto__"] }] };
  assert.equal((await api(request(special))).status, 200);
});

test("reuses normalized identical reports with original timestamps and isolates visitor and threshold changes", async () => {
  let calls = 0;
  let now = 0;
  const api = createCheckHandler(async (input) => { calls++; return report(input); }, { env, now: () => now });
  const a = { "x-vercel-forwarded-for": "203.0.113.1" };
  const b = { "x-vercel-forwarded-for": "203.0.113.2" };
  const first = await api(request(plan, a));
  assert.equal(first.headers.get("x-factlock-cache"), "miss");
  const same = { ...plan, name: " Plan ", assumptions: [
    { ...plan.assumptions[0], input: { quote: "INR", base: "USD" } },
  ] };
  const hit = await api(request(same, a));
  assert.equal(hit.headers.get("x-factlock-cache"), "hit");
  assert.deepEqual(await hit.json(), await first.json());
  assert.equal(calls, 1);
  assert.equal((await api(request(plan, b))).headers.get("x-factlock-cache"), "miss");
  const different: Plan = { ...plan, assumptions: [{ ...plan.assumptions[0], limit: { op: "<=", value: 50 } }] };
  assert.equal((await (await api(request(different, a))).json()).results[0].status, "broken");
  assert.equal(calls, 3);
  now += 120_000;
  assert.equal((await api(request(plan, a))).headers.get("x-factlock-cache"), "miss");
  assert.equal(calls, 4);
});

test("coalesces in-flight requests and limits active plans without consuming slots for duplicates", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let calls = 0;
  const api = createCheckHandler(async (input) => {
    if (++calls === 2) entered.resolve();
    await release.promise;
    return report(input);
  }, { env });
  const first = api(request(plan));
  const same = api(request(plan));
  const second = api(request({ ...plan, name: "Second" }));
  await entered.promise;
  const third = await api(request({ ...plan, name: "Third" }));
  assert.equal(third.status, 429);
  assert.equal(third.headers.get("retry-after"), "5");
  release.resolve();
  assert.deepEqual((await Promise.all([first, same, second])).map((response) => response.headers.get("x-factlock-cache")),
    ["miss", "shared", "miss"]);
  assert.equal(calls, 2);
  assert.equal((await api(request({ ...plan, name: "Third" }))).status, 200);
});

test("deduplicates equivalent assumptions and preserves distinct IDs and dependent parts", async () => {
  const [assumption] = plan.assumptions;
  const limit = { op: "<=" as const, value: 50 };
  const input: Plan = { ...plan, assumptions: [
    { ...assumption, id: "constructor", limit },
    { ...assumption, id: "prototype", statement: "Same check", limit },
    { ...assumption, id: "__proto__", limit: { op: "<=", value: 100 } },
  ], parts: [{ id: "trip", name: "Trip", dependsOn: ["prototype"] }] };
  const api = createCheckHandler(async (passed) => {
    assert.deepEqual(passed.assumptions.map(({ id }) => id), ["constructor", "__proto__"]);
    return report(passed);
  }, { env });
  const response = await api(request(input));
  const result: PlanReport = await response.json();
  assert.deepEqual(result.plan, input);
  assert.deepEqual(result.results.map(({ assumptionId, status }) => [assumptionId, status]),
    [["constructor", "broken"], ["prototype", "broken"], ["__proto__", "holds"]]);
  assert.deepEqual(result.affected, [{ partId: "trip", because: ["prototype"] }]);
});

test("failed and partial jobs are not cached and raw provider data never enters the response", async () => {
  let calls = 0;
  const sensitive = "provider token and upstream body";
  const api = createCheckHandler(async (input) => {
    if (++calls === 1) throw new RouterError("upstream", "provider:get:/route", sensitive);
    const result = report(input);
    if (calls === 2) {
      const fields = result.results[0];
      Object.assign(fields, { status: "unchecked", reason: sensitive, privateData: sensitive,
        trace: [{ action: "execute", need: "Find data", routeId: "service:get:/route?token=x",
          service: sensitive, outcome: "failed", ms: 2, message: sensitive, raw: sensitive }] });
    }
    return result;
  }, { env });
  const failure = await api(request(plan));
  assert.equal(failure.status, 503);
  assert.ok(!(await failure.text()).includes(sensitive));
  const partial = await api(request(plan));
  assert.equal(partial.status, 200);
  assert.ok(!(await partial.text()).includes(sensitive));
  assert.equal((await api(request(plan))).headers.get("x-factlock-cache"), "miss");
  assert.equal((await api(request(plan))).headers.get("x-factlock-cache"), "hit");
});

test("preserves actionable public diagnostics from the current checkers", async () => {
  const message = "Open-Meteo's forecast doesn't reach that far yet. Try 15 days";
  const api = createCheckHandler(async (input) => {
    const result = report(input);
    Object.assign(result.results[0], { status: "unchecked", reason: message });
    return result;
  }, { env });
  const response = await api(request(plan));
  assert.equal((await response.json()).results[0].reason, message);
});

test("removes unsafe source links and blocks a configured key even if it appears in evidence", async () => {
  const key = "a-credential-for-testing";
  const api = createCheckHandler(async (input) => {
    const result = report(input);
    Object.assign(result.results[0], input.name === "Plan"
      ? { source: { name: "Spoof", url: "https://openalex.org@evil.example/works" } }
      : { matched: key });
    return result;
  }, { env, protectedKey: () => key });
  assert.equal((await (await api(request(plan))).json()).results[0].source, undefined);
  const response = await api(request({ ...plan, name: "Other" }));
  assert.equal(response.status, 503);
  assert.ok(!(await response.text()).includes(key));
});

test("returns a deadline without releasing the execution slot until the engine settles", async () => {
  const release = Promise.withResolvers<void>();
  const api = createCheckHandler(async (input) => { await release.promise; return report(input); }, {
    env, executionTimeoutMs: 20,
  });
  const first = api(request(plan));
  const next = api(request({ ...plan, name: "Second" }));
  assert.deepEqual((await Promise.all([first, next])).map(({ status }) => status), [504, 504]);
  assert.equal((await api(request({ ...plan, name: "Third" }))).status, 429);
  release.resolve();
  await new Promise<void>((resolve) => setImmediate(resolve));
  const retry = await api(request(plan));
  assert.equal(retry.status, 200);
  assert.equal(retry.headers.get("x-factlock-cache"), "miss");
});

test("enforces per-visitor and global sliding windows and permits requests after expiration", () => {
  let time = 0;
  const limit = rateLimit(3, 2, () => time);
  assert.equal(limit("a"), undefined);
  time += 500;
  assert.equal(limit("a"), undefined);
  assert.equal(limit("a"), 60);
  assert.equal(limit("b"), undefined);
  assert.equal(limit("c"), 60);
  time = 60_000;
  assert.equal(limit("a"), undefined);
  assert.equal(limit("b"), 1);
});

test("counts invalid allowed-origin requests and returns retry information", async () => {
  const api = createCheckHandler(async () => assert.fail("engine was called"), { env, now: () => 0 });
  for (let index = 0; index < 12; index++) assert.equal((await api(request(null))).status, 400);
  const response = await api(request(null));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "60");
});
