import assert from "node:assert/strict";
import { test } from "node:test";
import { discover, type RouteFinder } from "../../src/engine/discover.ts";
import { RouterError, type ErrorKind } from "../../src/router.ts";
import type { TraceStep } from "../../src/types.ts";

const STEP = {
  need: "exchange rate",
  accept: (routeId: string) => routeId.startsWith("good:"),
  backupRouteIds: ["back:get:/a", "back:get:/b"],
};
const found = (...routeIds: string[]) => routeIds.map((routeId) => ({ routeId, service: routeId.split(":")[0] }));
const failure = (kind: ErrorKind) => new RouterError(kind, "search:routes", "upstream secret text");

/** Answers each search with the next item: route ids, or an error to throw. */
function finder(...answers: (string[] | Error)[]) {
  const searches: string[] = [];
  const router: RouteFinder = {
    async findRoutes(need) {
      searches.push(need);
      const answer = answers.shift();
      assert.ok(answer, "unexpected extra search");
      if (answer instanceof Error) throw answer;
      return found(...answer);
    },
  };
  return { router, searches };
}

async function run(router: RouteFinder, step = STEP, now?: () => number) {
  const trace: TraceStep[] = [];
  const routes = await discover(step, router, (entry) => trace.push(entry), now);
  return { routes, trace };
}

test("uses the first route the step accepts, then the backups", async () => {
  const { router } = finder(["wrong:get:/", "good:get:/1", "good:get:/2"]);
  const { routes, trace } = await run(router);
  assert.deepEqual(routes, ["good:get:/1", "back:get:/a", "back:get:/b"]);
  assert.deepEqual(
    trace.map(({ outcome, service, routeId }) => [outcome, service, routeId]),
    [["ok", "good", "good:get:/1"]],
  );
});

test("does not list a backup twice when search finds it", async () => {
  const { router } = finder(["back:get:/b"]);
  const step = { ...STEP, accept: (routeId: string) => routeId === "back:get:/b" };
  assert.deepEqual((await run(router, step)).routes, ["back:get:/b", "back:get:/a"]);
});

test("uses the backups when search finds no route that fits", async () => {
  for (const answer of [["wrong:get:/"], []]) {
    const { routes, trace } = await run(finder(answer).router);
    assert.deepEqual(routes, STEP.backupRouteIds);
    assert.equal(trace.length, 1);
    assert.deepEqual([trace[0].outcome, trace[0].routeId], ["backup", "back:get:/a"]);
  }
});

test("fails when there is neither a fitting route nor a backup", async () => {
  const trace: TraceStep[] = [];
  const step = { ...STEP, backupRouteIds: [] };
  await assert.rejects(
    discover(step, finder(["wrong:get:/"]).router, (entry) => trace.push(entry)),
    (error: RouterError) => error.kind === "not_found",
  );
  assert.deepEqual(trace.map((entry) => entry.outcome), ["failed"]);
});

test("keeps the reason when search fails and there is no backup", async () => {
  const step = { ...STEP, backupRouteIds: [] };
  const { router } = finder(failure("network"));
  await assert.rejects(run(router, step), (error: RouterError) => error.kind === "network");
});

test("uses the backups when search fails", async () => {
  const { routes, trace } = await run(finder(failure("upstream")).router);
  assert.deepEqual(routes, STEP.backupRouteIds);
  assert.equal(trace[0].outcome, "backup");
  assert.ok(!JSON.stringify(trace).includes("secret"));
});

test("stops when our key is rejected", async () => {
  const trace: TraceStep[] = [];
  await assert.rejects(
    discover(STEP, finder(failure("auth")).router, (entry) => trace.push(entry)),
    (error: RouterError) => error.kind === "auth",
  );
  assert.deepEqual(trace.map((entry) => entry.outcome), ["failed"]);
});

test("records a retried search", async () => {
  const router: RouteFinder = {
    async findRoutes(_need, options) {
      options?.onEvent?.({ label: "search:routes", attempt: 1, ms: 5, outcome: "retry" });
      return found("good:get:/1");
    },
  };
  assert.deepEqual((await run(router)).trace.map((entry) => entry.outcome), ["retry", "ok"]);
});

test("searches once for the same need, even when two ask together", async () => {
  const { router, searches } = finder(["good:get:/1"]);
  const [first, second] = await Promise.all([run(router), run(router)]);
  const third = await run(router);
  assert.equal(searches.length, 1);
  assert.deepEqual(second.routes, first.routes);
  assert.equal(third.trace[0].message, "Remembered from an earlier search");
});

test("searches again for another need or another router", async () => {
  const { router, searches } = finder(["good:get:/1"], ["good:get:/2"]);
  await run(router);
  await run(router, { ...STEP, need: "weather" });
  assert.deepEqual(searches, ["exchange rate", "weather"]);
  assert.deepEqual((await run(finder(["good:get:/3"]).router)).routes[0], "good:get:/3");
});

test("forgets a failed or empty search", async () => {
  const { router, searches } = finder(failure("network"), [], ["good:get:/1"]);
  await run(router);
  await run(router);
  assert.equal((await run(router)).routes[0], "good:get:/1");
  assert.equal(searches.length, 3);
});

test("forgets a remembered route after a while", async () => {
  const { router, searches } = finder(["good:get:/1"], ["good:get:/2"]);
  let time = 0;
  const now = () => time;
  await run(router, STEP, now);
  time = 10 * 60_000 - 1;
  assert.equal((await run(router, STEP, now)).routes[0], "good:get:/1");
  time += 1;
  assert.equal((await run(router, STEP, now)).routes[0], "good:get:/2");
  assert.equal(searches.length, 2);
});

test("gives up on a slow search and uses the backups, even if the router ignores the signal", async () => {
  let signal: AbortSignal | undefined;
  let searches = 0;
  const router: RouteFinder = {
    findRoutes(_need, options) {
      searches += 1;
      signal = options?.signal;
      return new Promise(() => {});
    },
  };
  const trace: TraceStep[] = [];
  const search = (step = STEP) => discover(step, router, (entry) => trace.push(entry), Date.now, 20);
  // The limit's timer does not keep Node running, so hold it open here.
  const alive = setTimeout(() => {}, 5000);
  assert.deepEqual(await search(), STEP.backupRouteIds);
  assert.equal(signal?.aborted, true);
  assert.equal(trace[0].message, "Search did not answer, so we used a tested one");
  await assert.rejects(search({ ...STEP, backupRouteIds: [] }), (error: RouterError) => error.kind === "network");
  clearTimeout(alive);
  assert.equal(searches, 2, "a search that timed out is not remembered");
});
