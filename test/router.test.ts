import assert from "node:assert/strict";
import { test } from "node:test";
import { Router, RouterError, type RouterEvent } from "../src/router.ts";

type Reply = { http?: number; result?: unknown; error?: string; raw?: string; fail?: string };

function setup(replies: Reply[]) {
  const sent: { name: string; code: string }[] = [];
  const events: RouterEvent[] = [];
  const waits: number[] = [];
  const router = new Router({
    apiKey: "secret-key",
    onEvent: (event) => events.push(event),
    sleep: async (ms) => void waits.push(ms),
    fetch: async (_url, init) => {
      const { params } = JSON.parse(String(init?.body));
      sent.push({ name: params.name, code: params.arguments.code });
      const reply = replies.shift();
      assert.ok(reply, "unexpected extra request");
      if (reply.fail) throw new Error(reply.fail);
      const structuredContent = { result: reply.result ?? null, error: reply.error ?? null };
      return new Response(reply.raw ?? JSON.stringify({ result: { structuredContent } }), {
        status: reply.http ?? 200,
      });
    },
  });
  return { router, sent, events, waits };
}

const ok = (body: unknown): Reply => ({ result: { status: 200, body } });
const status = (code: number, body: unknown = {}, headers = {}): Reply => ({
  result: { status: code, body, headers },
});
const GET = { routeId: "svc:get:/thing" };
const kindOf = (kind: string) => (error: unknown) => error instanceof RouterError && error.kind === kind;

test("returns the body of a successful call", async () => {
  const { router } = setup([ok({ a: 1 })]);
  const result = await router.call(GET);
  assert.deepEqual([result.body, result.attempts], [{ a: 1 }, 1]);
});

test("passes input as data, never as code", async () => {
  const { router, sent } = setup([ok(1)]);
  const nasty = '"}); process.exit(); //`${1}\n';
  await router.call({ ...GET, query: { q: nasty } });
  const argument = sent[0].code.slice("async () => produck.call(".length, -1);
  assert.equal(JSON.parse(argument).query.q, nasty);
});

test("retries a temporary failure and logs it", async () => {
  const { router, events } = setup([status(503), { fail: "socket closed" }, ok("done")]);
  assert.equal((await router.call(GET)).attempts, 3);
  assert.deepEqual(events.map((event) => event.outcome), ["retry", "retry", "ok"]);
});

test("gives up after the last attempt", async () => {
  const { router } = setup([status(500), status(500), status(500)]);
  await assert.rejects(router.call(GET), (error: RouterError) => error.attempts === 3 && error.kind === "upstream");
});

test("waits as long as the service asks, up to 10 seconds", async () => {
  const { router, waits } = setup([
    status(429, {}, { "retry-after": "2" }),
    status(429, {}, { "retry-after": "900" }),
    ok(1),
  ]);
  await router.call(GET);
  assert.deepEqual(waits, [2000, 10_000]);
});

test("does not repeat a write, but repeats a POST marked safe", async () => {
  const post = { routeId: "svc:post:/thing" };
  const write = setup([status(503)]);
  await assert.rejects(write.router.call(post), kindOf("upstream"));
  const read = setup([status(503), ok(1)]);
  assert.equal((await read.router.call({ ...post, idempotent: true })).attempts, 2);
});

test("tells a rejected key from a service that is not connected", async () => {
  const badKey: Reply = { http: 401, raw: '{"error":"unauthorized"}' };
  const unconnected: Reply = { http: 401, raw: '{"jsonrpc":"2.0","id":1,"error":{"code":-32000}}' };
  await assert.rejects(setup([badKey]).router.call(GET), kindOf("auth"));
  await assert.rejects(setup([unconnected]).router.call(GET), kindOf("connect_required"));
  // Another source may still work without the connection, but not without a valid key.
  const next = { routeId: "b:get:/" };
  assert.equal((await setup([unconnected, ok(1)]).router.callFirst([GET, next])).routeId, "b:get:/");
  await assert.rejects(setup([badKey]).router.callFirst([GET, next]), kindOf("auth"));
});

test("explains calls the router refused to send", async () => {
  const errors = [{ field: "query.latitude", problem: "missing" }];
  const invalid = setup([{ result: { error: "preflight_failed", errors } }]);
  await assert.rejects(invalid.router.call(GET), /query\.latitude missing/);
  const unknown = setup([{ result: { error: "route_not_found" } }]);
  await assert.rejects(unknown.router.call(GET), kindOf("not_found"));
});

test("treats an answer without a status as a failure", async () => {
  const { router } = setup([{ result: { message: "Something odd" } }]);
  await assert.rejects(router.call(GET), /Something odd/);
});

test("names each kind of service error", async () => {
  const cases: [Reply, string][] = [
    [status(401), "connect_required"],
    [status(403, { message: "API rate limit exceeded" }), "rate_limited"],
    [status(404), "not_found"],
    [status(400, { reason: "Latitude out of range" }), "bad_request"],
    [{ error: "Sandbox execution failed" }, "router"],
    [{ raw: "<html>" }, "router"],
  ];
  for (const [reply, kind] of cases) await assert.rejects(setup([reply]).router.call(GET), kindOf(kind));
});

test("falls back to the next source and says what it skipped", async () => {
  const { router } = setup([status(403, { message: "rate limit" }), ok("from b")]);
  const result = await router.callFirst([{ routeId: "a:get:/" }, { routeId: "b:get:/" }]);
  assert.equal(result.body, "from b");
  assert.deepEqual(result.skipped.map((error) => error.label), ["a:get:/"]);
});

test("reports every source when all fail", async () => {
  const { router } = setup([status(404), status(404)]);
  await assert.rejects(router.callFirst([{ routeId: "a:get:/" }, { routeId: "b:get:/" }]), /a:get.*b:get/);
});

test("never puts the key in errors or events", async () => {
  const { router, events } = setup([{ http: 401 }]);
  const error = await router.call(GET).catch((caught) => caught);
  assert.ok(!JSON.stringify([events, error.message, error]).includes("secret-key"));
});

test("finds routes with a single request", async () => {
  const routes = [{ routeId: "a:get:/", service: "a" }];
  const { router, sent } = setup([{ result: routes }]);
  assert.deepEqual(await router.findRoutes("a need"), routes);
  assert.deepEqual(sent.map((request) => request.name), ["search"]);
  assert.ok(sent[0].code.includes('"a need"'));
});

test("rejects a search answer that is not a list of routes", async () => {
  const { router } = setup([{ result: { providers: [] } }]);
  await assert.rejects(router.findRoutes("a need"), kindOf("router"));
});

test("tells a call's own listener about that call only", async () => {
  const { router, events } = setup([ok(1), ok(2)]);
  const own: string[] = [];
  await router.call(GET, { onEvent: (event) => own.push(event.label) });
  await router.call({ routeId: "other:get:/" });
  assert.deepEqual(own, [GET.routeId]);
  assert.equal(events.length, 2);
});

test("stops retrying once the signal is aborted", async () => {
  const { router, sent } = setup([status(503)]);
  const stop = new AbortController();
  const call = router.call(GET, { signal: stop.signal, onEvent: () => stop.abort() });
  await assert.rejects(call, kindOf("upstream"));
  assert.equal(sent.length, 1);
});
