import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ApiError,
  changePlan,
  checkPlan,
  createPlan,
  deletePlan,
  getAccount,
  getPlan,
  listPlans,
  problemText,
  statusOf,
} from "../../app/components/account/api.ts";
import { samplePlan } from "../../src/samples/plan.ts";
import { sampleReport } from "../../src/samples/report.ts";

const FAILED = "Something went wrong. Try again in a moment.";
const at = "2026-12-31T10:00:00.000Z";
const summary = {
  id: "p1",
  name: "Trip",
  watched: false,
  revision: 1,
  createdAt: at,
  updatedAt: at,
  latest: { checkedAt: at, counts: { holds: 1, at_risk: 0, broken: 0, unchecked: 0 }, affected: 0 },
};
const good = { id: "c1", checkedAt: at, trigger: "daily", report: sampleReport };
const failed = { id: "c2", checkedAt: at, trigger: "manual", error: "The check failed" };
const detail = { plan: { ...summary, plan: samplePlan }, history: [failed, good] };

const answer = (data: unknown, status = 200) => async () => Response.json(data, { status });
async function failure(run: Promise<unknown>) {
  try {
    await run;
  } catch (e) {
    return { text: problemText(e), status: statusOf(e) };
  }
  assert.fail("the call should have failed");
}

test("good replies are returned", async () => {
  for (const account of [
    { enabled: false },
    { enabled: true, providers: ["github"], user: null },
    { enabled: true, providers: ["github", "google"], user: { name: "A", image: "https://x/y.png" } },
  ])
    assert.deepEqual(await getAccount(answer(account)), account);
  assert.deepEqual(await listPlans(answer({ plans: [summary] })), [summary]);
  assert.deepEqual(await createPlan(samplePlan, answer(summary, 201)), summary);
  assert.deepEqual(await getPlan("p1", answer(detail)), detail);
  assert.deepEqual(await checkPlan("p1", answer(failed)), failed);
  await deletePlan("p1", async () => new Response(null, { status: 204 }));
});

test("requests carry the method, the body and a safe address", async () => {
  const seen: [string, RequestInit][] = [];
  const send = async (url: any, init?: RequestInit) => {
    seen.push([url, init!]);
    return Response.json(summary);
  };
  await createPlan(samplePlan, send);
  await changePlan("a/b?c", { plan: samplePlan, revision: 4 }, send);
  assert.equal(seen[0][0], "/api/plans");
  assert.equal(seen[0][1].method, "POST");
  assert.deepEqual(JSON.parse(seen[0][1].body as string), { plan: samplePlan });
  assert.equal(seen[1][0], "/api/plans/a%2Fb%3Fc");
  assert.equal(seen[1][1].method, "PATCH");
  assert.equal(JSON.parse(seen[1][1].body as string).revision, 4);
});

test("a refusal shows the server's words and keeps the status", async () => {
  const words = "You can watch at most 3 plans";
  assert.deepEqual(await failure(changePlan("p1", { watched: true }, answer({ error: words }, 409))), {
    text: words,
    status: 409,
  });
  assert.equal((await failure(deletePlan("p1", answer({ error: "Not found" }, 404))))?.status, 404);
});

test("odd replies get plain words", async () => {
  const replies = [
    async () => new Response("<html>Bad gateway</html>", { status: 502 }),
    async () => new Response("", { status: 500 }),
    async () => new Response("<html></html>"),
    answer({ error: 5 }, 500),
    answer(null),
    answer({}),
  ];
  for (const send of replies) assert.equal((await failure(listPlans(send))).text, FAILED);
  assert.equal((await failure(deletePlan("p1", answer({})))).text, FAILED);
});

test("wrong shapes are refused", async () => {
  const accounts = [
    {},
    { enabled: "yes" },
    { enabled: true, providers: ["x"], user: null },
    { enabled: true, providers: [] },
    { enabled: true, providers: [], user: {} },
  ];
  for (const bad of accounts) await assert.rejects(getAccount(answer(bad)), ApiError);
  const summaries = [
    { ...summary, id: "" },
    { ...summary, watched: 1 },
    { ...summary, updatedAt: "soon" },
    { ...summary, latest: { ...summary.latest, counts: { holds: 1 } } },
    { ...summary, latest: null },
    { ...summary, revision: undefined },
    { ...summary, missed: "soon" },
  ];
  for (const bad of summaries) await assert.rejects(listPlans(answer({ plans: [bad] })), ApiError);
  const entries = [
    { ...good, report: {} },
    { ...good, report: undefined },
    { ...good, trigger: "other" },
    // A failed check must not carry a result.
    { ...good, error: "Failed" },
    { ...failed, error: 3 },
  ];
  for (const bad of entries) await assert.rejects(checkPlan("p1", answer(bad)), ApiError);
  await assert.rejects(getPlan("p1", answer({ ...detail, plan: summary })), ApiError);
  await assert.rejects(getPlan("p1", answer({ ...detail, history: [{}] })), ApiError);
});

test("lost connections, timeouts and unknown errors never show raw text", async () => {
  const throwing = async (error: Error) => (await failure(listPlans(async () => Promise.reject(error)))).text;
  assert.equal(
    await throwing(new TypeError("Failed to fetch")),
    "Couldn't reach FactLock. Check your connection and try again.",
  );
  assert.equal(
    await throwing(new DOMException("signal timed out", "TimeoutError")),
    "That took too long. Try again.",
  );
  assert.equal(await throwing(new Error("ECONNRESET at 10.0.0.1")), FAILED);
});

test("one unreadable stored report becomes a failed check, not the whole page", async () => {
  const odd = { ...good, id: "c3", report: { ...sampleReport, results: [] } };
  const found = await getPlan("p1", answer({ ...detail, history: [odd, good] }));
  assert.deepEqual(found.history, [
    { id: "c3", checkedAt: at, trigger: "daily", error: "This result can't be shown." },
    good,
  ]);
});
