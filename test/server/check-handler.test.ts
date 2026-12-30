import assert from "node:assert/strict";
import { test } from "node:test";
import { checkers } from "../../src/checkers/index.ts";
import { runChecks, type RunOptions } from "../../src/engine/run.ts";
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

test("shares normalized identical reports between visitors and keeps threshold changes apart", async () => {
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
  assert.equal((await api(request(plan, b))).headers.get("x-factlock-cache"), "hit");
  const different: Plan = { ...plan, assumptions: [{ ...plan.assumptions[0], limit: { op: "<=", value: 50 } }] };
  assert.equal((await (await api(request(different, a))).json()).results[0].status, "broken");
  assert.equal(calls, 2);
  now += 120_000;
  assert.equal((await api(request(plan, a))).headers.get("x-factlock-cache"), "miss");
  assert.equal(calls, 3);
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
  const first = api(request(plan, { "x-vercel-forwarded-for": "203.0.113.1" }));
  const same = api(request(plan, { "x-vercel-forwarded-for": "203.0.113.2" }));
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

test("failed and partial jobs are not cached and unknown fields never enter the response", async () => {
  let calls = 0;
  const sensitive = "provider token and upstream body";
  const api = createCheckHandler(async (input) => {
    if (++calls === 1) throw new RouterError("upstream", "provider:get:/route", sensitive);
    const result = report(input);
    if (calls === 2) {
      const fields = result.results[0];
      Object.assign(fields, { status: "unchecked", privateData: sensitive,
        trace: [{ action: "execute", need: "Find data", routeId: "service:get:/route?token=x",
          service: sensitive, outcome: "failed", ms: 2, raw: sensitive }] });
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

test("shows the engine's own reasons word for word and none of the router's text", async () => {
  const secret = "sk-secret upstream body";
  const router: RunOptions["router"] = {
    findRoutes: async () => [],
    async call<T>({ routeId }: { routeId: string }, options: Parameters<RunOptions["router"]["call"]>[1] = {}) {
      options.onEvent?.({ label: routeId, attempt: 1, ms: 1, outcome: "retry", kind: "upstream", message: secret });
      if (routeId.startsWith("frankfurter:")) throw new RouterError("not_found", routeId, secret, { status: 404 });
      const body = routeId.startsWith("osv:") ? {} : { data: { metadata: { statusCode: 404 } } };
      return { routeId, status: 200, body: body as T, truncated: false, attempts: 1 };
    },
  };
  const [rate] = plan.assumptions;
  const input: Plan = { ...plan, assumptions: [
    { ...rate, id: "unknown", input: { base: "USD", quote: "ZZZ" } },
    { ...rate, id: "same", input: { base: "USD", quote: "USD" } },
    { id: "missing", type: "package_security", statement: "lodash is safe",
      input: { ecosystem: "npm", name: "lodash", version: "99.0.0" }, limit: { op: "<=", value: 0 } },
  ] };
  const api = createCheckHandler(async (passed) => ({
    plan: passed, checkedAt: time, affected: [], results: await runChecks(passed, { checkers, router }),
  }), { env });
  const response = await api(request(input));
  assert.equal(response.status, 200);
  const body = await response.text();
  assert.ok(!body.includes(secret));
  const { results }: PlanReport = JSON.parse(body);
  assert.deepEqual(results.map(({ reason }) => reason), [
    "Frankfurter has no rate for USD to ZZZ",
    "Choose two different currencies",
    "npm has no package lodash with version 99.0.0",
  ]);
  const messages = results[0].trace.map(({ message }) => message);
  assert.ok(messages.includes("The data source is having problems"));
  assert.ok(messages.includes("The data source has no answer for this"));
});

test("limits the length and characters of reasons and messages and explains a missing reason", async () => {
  const long = "a\n" + "b".repeat(400);
  const shown = "a " + "b".repeat(298);
  const api = createCheckHandler(async (input) => {
    const result = report(input);
    Object.assign(result.results[0], { status: "unchecked", reason: input.name === "Plan" ? long : undefined,
      trace: [{ action: "search", need: "Find data", outcome: "failed", ms: 1, message: long }] });
    return result;
  }, { env });
  const [result] = (await (await api(request(plan))).json()).results;
  assert.equal(result.reason, shown);
  assert.equal(result.trace[0].message, shown);
  const other = await api(request({ ...plan, name: "Other" }));
  assert.equal((await other.json()).results[0].reason, "The data source could not verify this assumption");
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
  for (let index = 0; index < 30; index++) assert.equal((await api(request(null))).status, 400);
  const response = await api(request(null));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "60");
  assert.equal((await response.json()).error, "Too many check requests. Try again in 60 seconds");
});

test("allows six new plans per visitor each minute and says how long to wait", async () => {
  let now = 0;
  const api = createCheckHandler(async (input) => report(input), { env, now: () => now });
  const edited = (name: string) => api(request({ ...plan, name }));
  for (let index = 0; index < 6; index++) assert.equal((await edited(`Edit ${index}`)).status, 200);
  for (const [time, seconds, unit] of [[6_000, "54", "seconds"], [59_500, "1", "second"]] as const) {
    now = time;
    const response = await edited("One more");
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), seconds);
    assert.equal((await response.json()).error, `Too many new plan checks. Try again in ${seconds} ${unit}`);
  }
});

test("a changed system clock moves neither the cache lifetime nor the waiting time", async (t) => {
  let wall = Date.now();
  t.mock.method(Date, "now", () => wall);
  const api = createCheckHandler(async (input) => report(input), { env });
  await api(request(plan));
  wall += 60 * 60_000;
  assert.equal((await api(request(plan))).headers.get("x-factlock-cache"), "hit");
  wall -= 2 * 60 * 60_000;
  let response = await api(request(plan));
  for (let index = 0; index < 30 && response.status === 200; index++) response = await api(request(plan));
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get("retry-after")) <= 60);
});
