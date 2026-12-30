import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { runChecks, type RunOptions } from "../../src/engine/run.ts";
import { Router, RouterError, type CallOptions, type ErrorKind, type RouterEvent } from "../../src/router.ts";
import { ASSUMPTION_TYPES, CheckProblem, type AssumptionType, type Checker, type Plan } from "../../src/types.ts";

const SECRET = "upstream secret text";
const FOUND = "found:get:/x";
const BACKUP = "back:get:/x";

function checker(read: Checker["read"], validate: Checker["validate"] = () => undefined): Checker {
  return {
    type: "weather",
    label: "Test",
    fields: [],
    limit: { kind: "number", label: "At most", op: "<=", example: 1 },
    validate,
    read,
  };
}

const source = { name: "Test", url: "https://example.com" };
const reading = (actual: number) => ({ actual, source });

/** A checker that asks the router for a number. */
const asking = (backupRouteIds = [BACKUP]) =>
  checker(async (_input, tools) =>
    reading(
      (await tools.use({
        need: "a number",
        accept: (routeId) => routeId === FOUND,
        backupRouteIds,
        request: {},
      })) as number,
    ),
  );

const checkers = (one: Checker, more: Partial<Record<AssumptionType, Checker>> = {}) =>
  ({ ...Object.fromEntries(ASSUMPTION_TYPES.map((type) => [type, one])), ...more }) as RunOptions["checkers"];

const plan = (count = 1, type: AssumptionType = "weather"): Plan => ({
  version: 1,
  name: "Test",
  parts: [],
  assumptions: Array.from({ length: count }, (_, index) => ({
    id: `a${index}`,
    type,
    statement: "At most 10",
    input: { n: String(index) },
    limit: { op: "<=", value: 10 },
  })),
});

type Act = { retries?: ErrorKind[]; fail?: ErrorKind; body?: unknown; truncated?: boolean };

/** A made-up router: search finds FOUND, and each route behaves as `acts` says. */
function router(acts: Record<string, Act>) {
  const called: string[] = [];
  const fake: RunOptions["router"] = {
    findRoutes: async () => [{ routeId: FOUND, service: "found" }],
    async call<T>({ routeId }: { routeId: string }, options: CallOptions = {}) {
      called.push(routeId);
      const { retries = [], fail, body, truncated = false } = acts[routeId];
      const emit = (outcome: RouterEvent["outcome"], ms: number, kind?: ErrorKind) =>
        options.onEvent?.({ label: routeId, attempt: 1, ms, outcome, kind, message: SECRET });
      for (const kind of retries) emit("retry", 11, kind);
      if (fail) {
        emit("failed", 22, fail);
        throw new RouterError(fail, routeId, SECRET);
      }
      emit("ok", 33);
      return { routeId, status: 200, body: body as T, truncated, attempts: retries.length + 1 };
    },
  };
  return { fake, called };
}

async function checkWith(acts: Record<string, Act>, one = asking()) {
  const { fake, called } = router(acts);
  const [result] = await runChecks(plan(), { checkers: checkers(one), router: fake });
  const calls = result.trace.filter((entry) => entry.action === "execute");
  assert.ok(!JSON.stringify(result).includes(SECRET), "upstream text leaked");
  return { result, called, calls, outcomes: calls.map((entry) => entry.outcome) };
}

const idle = router({}).fake;

test("gives a full result for a good answer", async () => {
  const { result, calls } = await checkWith({ [FOUND]: { body: 9.5 } });
  const { checkedAt, trace, ...rest } = result;
  assert.deepEqual(rest, { assumptionId: "a0", status: "at_risk", limitUsed: 0.95, actual: 9.5, source });
  assert.ok(!Number.isNaN(Date.parse(checkedAt)));
  assert.deepEqual(trace.map((entry) => entry.action), ["search", "execute"]);
  assert.deepEqual(calls[0], {
    action: "execute",
    need: "a number",
    service: "found",
    routeId: FOUND,
    outcome: "ok",
    ms: 33,
  });
});

test("keeps plan order when checks finish out of order", async () => {
  const slowFirst = checker(async ({ n }) => {
    await delay((3 - Number(n)) * 10);
    return reading(Number(n));
  });
  const results = await runChecks(plan(4), { checkers: checkers(slowFirst), router: idle });
  assert.deepEqual(results.map((result) => [result.assumptionId, result.actual]), [
    ["a0", 0],
    ["a1", 1],
    ["a2", 2],
    ["a3", 3],
  ]);
});

test("runs no more checks at once than asked", async () => {
  let running = 0;
  let most = 0;
  const counting = checker(async () => {
    most = Math.max(most, (running += 1));
    await delay(5);
    running -= 1;
    return reading(1);
  });
  const results = await runChecks(plan(7), { checkers: checkers(counting), router: idle, parallel: 2 });
  assert.equal(most, 2);
  assert.equal(results.length, 7);
});

test("lets the other checks finish when one fails", async () => {
  const flaky = checker(async ({ n }) => {
    if (n === "1") throw new CheckProblem("No such place");
    return reading(1);
  });
  const results = await runChecks(plan(3), { checkers: checkers(flaky), router: idle, parallel: 1 });
  assert.deepEqual(results.map((result) => result.status), ["holds", "unchecked", "holds"]);
  assert.equal(results[1].reason, "No such place");
});

test("gives up on a check that takes too long, and ignores what it does later", async () => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let finished: Promise<unknown> = gate;
  const late = checker((_input, tools) => {
    const work = gate.then(async () => {
      await tools.use({ need: "a number", accept: () => true, backupRouteIds: [], request: {} });
      return reading(1);
    });
    finished = work.catch((error) => error);
    return work;
  });
  // The time limit's own timer does not keep Node running, so hold it open here.
  const alive = setTimeout(() => {}, 5000);
  const { fake, called } = router({ [FOUND]: { body: 1 } });
  const started = Date.now();
  const [result] = await runChecks(plan(), { checkers: checkers(late), router: fake, timeLimitMs: 20 });
  assert.ok(Date.now() - started < 1000);
  assert.deepEqual([result.status, result.reason, result.trace], ["unchecked", "No answer in time", []]);
  release();
  await finished;
  clearTimeout(alive);
  assert.deepEqual(result.trace, []);
  assert.deepEqual(called, [], "no call after the time limit");
});

test("explains bad input, unknown types and values that can't be compared", async () => {
  const run = async (one: Checker, type: AssumptionType = "weather") =>
    (await runChecks(plan(1, type), { checkers: checkers(one), router: idle }))[0];
  const never = async () => assert.fail("read must not run");
  const invalid = await run(checker(never, () => "Enter a place"));
  assert.deepEqual([invalid.status, invalid.reason, invalid.actual], ["unchecked", "Enter a place", undefined]);
  const unknown = await run(checker(never), "toString" as AssumptionType);
  assert.equal(unknown.reason, "FactLock can't check this kind of assumption");
  const odd = await run(checker(async () => reading(NaN)));
  assert.deepEqual([odd.status, odd.reason], ["unchecked", "The answer can't be compared with the limit"]);
});

test("keeps the details of an unexpected error out of the result", async () => {
  const logged = mock.method(console, "error", () => {});
  const broken = checker(async () => {
    throw new TypeError(SECRET);
  });
  const [result] = await runChecks(plan(), { checkers: checkers(broken), router: idle });
  logged.mock.restore();
  assert.deepEqual([result.status, result.reason], ["unchecked", "Something went wrong in this check"]);
  assert.ok(!JSON.stringify(result).includes(SECRET));
  assert.equal(logged.mock.callCount(), 1);
});

test("uses a backup when the found route fails", async () => {
  const { result, calls, outcomes } = await checkWith({ [FOUND]: { fail: "upstream" }, [BACKUP]: { body: 1 } });
  assert.equal(result.status, "holds");
  assert.deepEqual(outcomes, ["backup", "ok"]);
  assert.deepEqual(calls.map((entry) => [entry.routeId, entry.ms]), [[FOUND, 22], [BACKUP, 33]]);
});

test("records a retry with the time of its own attempt", async () => {
  const { calls } = await checkWith({ [FOUND]: { retries: ["rate_limited"], body: 1 } });
  assert.deepEqual(calls.map((entry) => [entry.outcome, entry.ms]), [["retry", 11], ["ok", 33]]);
  assert.equal(calls[0].message, "The data source is limiting requests right now");
});

test("prefers the reason that points at the input when every route fails", async () => {
  for (const kind of ["bad_request", "not_found"] as const) {
    const { result, outcomes } = await checkWith({ [FOUND]: { fail: kind }, [BACKUP]: { fail: "upstream" } });
    assert.deepEqual(outcomes, ["backup", "failed"]);
    assert.match(result.reason ?? "", kind === "not_found" ? /no answer/ : /did not accept/);
  }
  const other = await checkWith({ [FOUND]: { fail: "network" }, [BACKUP]: { fail: "upstream" } });
  assert.equal(other.result.reason, "The data source is having problems");
});

test("stops at once when our key is rejected", async () => {
  const { result, called, outcomes } = await checkWith({ [FOUND]: { fail: "auth" }, [BACKUP]: { body: 1 } });
  assert.deepEqual([called, outcomes], [[FOUND], ["failed"]]);
  assert.equal(result.reason, "Produck rejected our key");
});

test("never passes a cut-off answer to the checker", async () => {
  const seen: unknown[] = [];
  const spy = checker(async (_input, tools) => {
    const step = { need: "a number", accept: () => true, backupRouteIds: [BACKUP], request: {} };
    seen.push(await tools.use(step));
    return reading(1);
  });
  const saved = await checkWith({ [FOUND]: { body: "half", truncated: true }, [BACKUP]: { body: "whole" } }, spy);
  assert.deepEqual([seen, saved.outcomes], [["whole"], ["backup", "ok"]]);
  const lost = await checkWith({ [FOUND]: { body: "half", truncated: true } }, asking([]));
  assert.deepEqual([lost.result.status, lost.result.actual, lost.outcomes], ["unchecked", undefined, ["failed"]]);
});

test("works with the real Router from search to answer", async () => {
  const codes: string[] = [];
  const real = new Router({
    apiKey: "secret-key",
    sleep: async () => {},
    fetch: async (_url, init) => {
      const { params } = JSON.parse(String(init?.body));
      codes.push(params.arguments.code);
      const answers = [
        [{ routeId: FOUND, service: "found" }],
        { status: 503, body: { message: SECRET } },
        { status: 500, body: { message: SECRET } },
        { status: 404, body: { message: SECRET } },
        { status: 200, body: 4 },
      ];
      const structuredContent = { result: answers[codes.length - 1], error: null };
      return new Response(JSON.stringify({ result: { structuredContent } }));
    },
  });
  const [result] = await runChecks(plan(), { checkers: checkers(asking()), router: real });
  assert.deepEqual([result.status, result.actual, result.limitUsed], ["holds", 4, 0.4]);
  assert.deepEqual(
    result.trace.map((entry) => [entry.action, entry.outcome, entry.routeId]),
    [
      ["search", "ok", FOUND],
      ["execute", "retry", FOUND],
      ["execute", "retry", FOUND],
      ["execute", "backup", FOUND],
      ["execute", "ok", BACKUP],
    ],
  );
  assert.equal(codes.length, 5);
  assert.ok(!JSON.stringify(result).includes(SECRET));
  assert.ok(!JSON.stringify(result).includes("secret-key"));
});
