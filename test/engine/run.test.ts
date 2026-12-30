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
        // A service's own error carries its status.
        const status = { not_found: 404, bad_request: 400, upstream: 503 }[fail as string];
        throw new RouterError(fail, routeId, SECRET, { status });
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

type Answer = { status: number; body?: unknown } | { error: string };

/** The real Router with a fake fetch. `execute` answers each call in turn, or never if it has none left. */
function realRouter(routeIds: string[], execute: Answer[]) {
  const signals: AbortSignal[] = [];
  const reply = (result: unknown) =>
    new Response(JSON.stringify({ result: { structuredContent: { result, error: null } } }));
  const real = new Router({
    apiKey: "secret-key",
    sleep: async () => {},
    fetch: async (_url, init) => {
      const { params } = JSON.parse(String(init?.body));
      if (params.name === "search") return reply(routeIds.map((routeId) => ({ routeId, service: "s" })));
      const signal = init?.signal as AbortSignal;
      signals.push(signal);
      const answer = execute.shift();
      if (answer) return reply(answer);
      return new Promise<Response>((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
      );
    },
  });
  return { real, signals };
}

/** Runs one check against a time limit. The limit's timer does not keep Node running, so this does. */
async function timed(one: Checker, router: RunOptions["router"]) {
  const alive = setTimeout(() => {}, 5000);
  const [result] = await runChecks(plan(), { checkers: checkers(one), router, timeLimitMs: 40 });
  clearTimeout(alive);
  return result;
}

test("retries a POST route, because a check only reads", async () => {
  const post = "found:post:/x";
  const { real } = realRouter([post], [{ status: 503 }, { status: 200, body: 1 }]);
  const one = checker(async (_input, tools) => {
    const step = { need: "a posted number", accept: () => true, backupRouteIds: [], request: {} };
    return reading((await tools.use(step)) as number);
  });
  const [result] = await runChecks(plan(), { checkers: checkers(one), router: real });
  assert.equal(result.status, "holds");
  assert.deepEqual(result.trace.map((entry) => entry.outcome), ["ok", "retry", "ok"]);
});

test("cancels the request of a check that ran out of time, and shows it in the trace", async () => {
  const { real, signals } = realRouter([FOUND], [{ status: 503 }]);
  const result = await timed(asking(), real);
  assert.equal(signals.at(-1)?.aborted, true);
  // Let the cancelled call finish failing: it must add nothing.
  await delay(10);
  assert.equal(result.reason, "No answer in time");
  assert.deepEqual(
    result.trace.map((entry) => [entry.action, entry.outcome, entry.routeId]),
    [
      ["search", "ok", FOUND],
      ["execute", "retry", FOUND],
      ["execute", "failed", FOUND],
    ],
  );
  const { ms, ...last } = result.trace[2];
  assert.ok(ms >= 0 && ms < 1000);
  assert.deepEqual(last, {
    action: "execute",
    need: "a number",
    service: "found",
    routeId: FOUND,
    outcome: "failed",
    message: "No answer in time",
  });
});

test("shows every step still running when time runs out, searches too", async () => {
  const hanging: RunOptions["router"] = {
    findRoutes: (need) => (need === "slow search" ? new Promise(() => {}) : Promise.resolve([])),
    call: () => new Promise(() => {}),
  };
  const both = checker(async (_input, tools) => {
    const step = (need: string) => ({ need, accept: () => true, backupRouteIds: [BACKUP], request: {} });
    await Promise.allSettled([tools.use(step("slow search")), tools.use(step("slow answer"))]);
    return reading(1);
  });
  const result = await timed(both, hanging);
  assert.deepEqual(
    result.trace.map((entry) => [entry.action, entry.need, entry.outcome, entry.routeId]),
    [
      ["search", "slow answer", "backup", BACKUP],
      ["search", "slow search", "failed", undefined],
      ["execute", "slow answer", "failed", BACKUP],
    ],
  );
});

test("does not blame the data when Produck has lost a route", async () => {
  // A refusal from Produck comes back as the call's result, with no status.
  const gone: Answer = { error: "route_not_found" };
  const busy = { status: 503 };
  const run = async (...answers: Answer[]) => {
    const { real } = realRouter([FOUND], answers);
    const [result] = await runChecks(plan(), { checkers: checkers(asking()), router: real });
    return result;
  };
  const mixed = await run(busy, busy, busy, gone);
  assert.equal(mixed.reason, "The data source is having problems");
  assert.equal(mixed.trace.at(-1)?.message, "Produck could not finish this request");
  assert.equal((await run(gone, gone)).reason, "Produck could not finish this request");
  assert.equal((await run(gone, { status: 404 })).reason, "The data source has no answer for this");
});
