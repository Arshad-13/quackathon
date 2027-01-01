import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createAuthHandler } from "../../src/accounts/auth-handler.ts";
import { createCronHandler } from "../../src/accounts/cron.ts";
import { discordNotifications } from "../../src/accounts/discord.ts";
import { discordCredentials } from "../../src/accounts/discord-credentials.ts";
import { createAccountHandlers } from "../../src/accounts/handlers.ts";
import * as store from "../../src/accounts/store.ts";
import { checkers } from "../../src/checkers/index.ts";
import { MAX_HISTORY, MAX_PLANS, MAX_WATCHED, MAX_WATCHED_OVERALL } from "../../src/accounts/types.ts";
import { createCheckHandler } from "../../src/server/check-handler.ts";
import type { Plan, PlanReport } from "../../src/types.ts";
import { env, plan, report, request, signUp, testDatabase } from "./helpers.ts";

let test_: Awaited<ReturnType<typeof testDatabase>>;
let runner: (input: Plan) => Promise<PlanReport>;

before(async () => { test_ = await testDatabase(); });
after(() => test_.pglite.close());
beforeEach(async () => {
  await test_.db.query('delete from "user"');
  runner = async (input) => report(input);
});

/** A fresh check handler each time, so that its cache and limits don't leak between tests. */
function api() {
  const check = createCheckHandler((input) => runner(input), { env });
  return { direct: check, ...createAccountHandlers({ services: () => test_.services, check, env }) };
}
type Api = ReturnType<typeof api>;

const user = (name = "a") => signUp(test_.services.auth, name);
const named = (name: string): Plan => ({ ...plan, name });
const json = (response: Response) => response.json() as Promise<any>;

async function save(handlers: Api, cookie: string, input = plan) {
  const response = await handlers.create(request("POST", "/api/plans", cookie, { plan: input }));
  assert.equal(response.status, 201);
  return (await json(response)).id as string;
}
const checkPlan = (handlers: Api, cookie: string, id: string) =>
  handlers.check(request("POST", `/api/plans/${id}/check`, cookie), id);
const patch = (handlers: Api, cookie: string, id: string, body: unknown) =>
  handlers.change(request("PATCH", `/api/plans/${id}`, cookie, body), id);
const detail = async (handlers: Api, cookie: string, id: string) =>
  json(await handlers.detail(request("GET", `/api/plans/${id}`, cookie), id));
/** Saves a new version of the plan, made from the one that is saved now. */
const edit = async (handlers: Api, cookie: string, id: string, input: Plan) =>
  patch(handlers, cookie, id, { plan: input, revision: (await detail(handlers, cookie, id)).plan.revision });

test("saves, lists, reads, checks and deletes a plan", async () => {
  const handlers = api();
  const { cookie } = await user();
  const id = await save(handlers, cookie);

  const checked = await checkPlan(handlers, cookie, id);
  assert.equal(checked.status, 200);
  assert.equal(checked.headers.get("cache-control"), "private, no-store");
  assert.equal(checked.headers.get("x-content-type-options"), "nosniff");
  const entry = await json(checked);
  assert.equal(entry.trigger, "manual");
  assert.equal(entry.report.results[0].status, "holds");

  const { plans } = await json(await handlers.list(request("GET", "/api/plans", cookie)));
  assert.deepEqual(plans[0].latest.counts, { holds: 1, at_risk: 0, broken: 0, unchecked: 0 });
  const found = await detail(handlers, cookie, id);
  assert.equal(JSON.stringify(found.plan.plan), JSON.stringify(plan));
  assert.equal(found.history.length, 1);

  const removed = await handlers.remove(request("DELETE", `/api/plans/${id}`, cookie), id);
  assert.equal(removed.status, 204);
  assert.equal(await removed.text(), "");
  assert.equal((await test_.db.query("select * from plan_check")).rows.length, 0);
});

test("a plan reads back with its keys in the same order", async () => {
  const handlers = api();
  const { cookie } = await user();
  const input: Plan = { ...plan, assumptions: [{
    id: "a1", type: "package_security", statement: "lodash is safe",
    input: { ecosystem: "npm", name: "lodash", version: "4.17.21" }, limit: { op: "=", value: 0 },
  }] };
  const found = checkers.package_security.limit;
  if (found.kind === "fixed") input.assumptions[0].limit = found.limit;
  const id = await save(handlers, cookie, input);
  await checkPlan(handlers, cookie, id);

  const read = await detail(handlers, cookie, id);
  assert.equal(JSON.stringify(read.plan.plan), JSON.stringify(input));
  assert.equal(JSON.stringify(read.history[0].report.plan), JSON.stringify(input));
  assert.deepEqual(Object.keys(read.history[0]).sort(), ["checkedAt", "id", "report", "trigger"]);

  const [assumption] = input.assumptions;
  const reordered = { ...input, assumptions: [{ ...assumption, input: { version: "4.17.21", name: "lodash", ecosystem: "npm" } }] };
  const same = await json(await edit(handlers, cookie, id, reordered));
  assert.ok(same.latest);
  assert.equal(same.updatedAt, read.plan.updatedAt);
});

test("someone else's plan answers 404 for everything", async () => {
  const handlers = api();
  const owner = await user("a");
  const other = await user("b");
  const id = await save(handlers, owner.cookie);

  const path = `/api/plans/${id}`;
  for (const response of [
    await handlers.detail(request("GET", path, other.cookie), id),
    await patch(handlers, other.cookie, id, { watched: true }),
    await patch(handlers, other.cookie, id, { plan: named("Stolen"), revision: 1 }),
    await checkPlan(handlers, other.cookie, id),
    await handlers.remove(request("DELETE", path, other.cookie), id),
  ]) assert.equal(response.status, 404);
  assert.deepEqual((await json(await handlers.list(request("GET", "/api/plans", other.cookie)))).plans, []);
  const found = await detail(handlers, owner.cookie, id);
  assert.equal(found.plan.name, "Plan");
  assert.equal(found.plan.watched, false);
  assert.equal(found.history.length, 0);
});

test("limits saved and watched plans for a burst of requests, which one connection runs in turn", async () => {
  const handlers = api();
  const people = [];
  for (let i = 0; i <= Math.ceil(MAX_WATCHED_OVERALL / MAX_WATCHED); i++) people.push(await user(`p${i}`));

  const { cookie } = people[0];
  const made = await Promise.all(Array.from({ length: MAX_PLANS + 3 }, (_, i) =>
    handlers.create(request("POST", "/api/plans", cookie, { plan: named(`P${i}`) }))));
  assert.equal(made.filter(({ status }) => status === 201).length, MAX_PLANS);
  assert.equal(made.filter(({ status }) => status === 409).length, 3);

  let watched = 0;
  let refused = 0;
  for (const person of people) {
    const own = (await json(await handlers.list(request("GET", "/api/plans", person.cookie)))).plans.map((p: any) => p.id);
    while (own.length < MAX_WATCHED + 1) own.push(await save(handlers, person.cookie));
    const answers = await Promise.all(own.slice(0, MAX_WATCHED + 1).map((id: string) => patch(handlers, person.cookie, id, { watched: true })));
    watched += answers.filter(({ status }) => status === 200).length;
    refused += answers.filter(({ status }) => status === 409).length;
  }
  assert.equal(watched, MAX_WATCHED_OVERALL);
  assert.equal(refused, people.length * (MAX_WATCHED + 1) - MAX_WATCHED_OVERALL);
});

test("a refused watch changes nothing, and watching again is fine", async () => {
  const handlers = api();
  const { cookie } = await user();
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(await save(handlers, cookie));
  for (const id of ids.slice(0, 3)) assert.equal((await patch(handlers, cookie, id, { watched: true })).status, 200);
  assert.equal((await patch(handlers, cookie, ids[0], { watched: true })).status, 200);
  assert.equal((await patch(handlers, cookie, ids[3], { watched: true, plan: named("New"), revision: 1 })).status, 409);
  assert.equal((await detail(handlers, cookie, ids[3])).plan.name, "Plan");
});

test("keeps only the newest checks", async () => {
  const handlers = api();
  const { cookie, id: userId } = await user();
  const id = await save(handlers, cookie);
  for (let i = 0; i < MAX_HISTORY + 3; i++) {
    const start = await store.startCheck(test_.db, userId, id);
    await store.recordCheck(test_.db, start!, "daily", { error: `run ${i}` });
  }
  const { history } = await detail(handlers, cookie, id);
  assert.equal(history.length, MAX_HISTORY);
  assert.equal(history[0].error, `run ${MAX_HISTORY + 2}`);
  assert.equal(history.at(-1).error, "run 3");
  assert.equal((await test_.db.query("select * from plan_check")).rows.length, MAX_HISTORY);
});

test("an edit hides the last result, and watching does not count as an edit", async () => {
  const handlers = api();
  const { cookie } = await user();
  const id = await save(handlers, cookie);
  await checkPlan(handlers, cookie, id);

  const before_ = (await detail(handlers, cookie, id)).plan;
  const watched = await json(await patch(handlers, cookie, id, { watched: true }));
  assert.ok(watched.latest);
  assert.equal(watched.updatedAt, before_.updatedAt);
  assert.ok((await json(await edit(handlers, cookie, id, plan))).latest, "the same plan is not an edit");

  const edited = await json(await edit(handlers, cookie, id, named("Edited")));
  assert.equal(edited.latest, undefined);
  assert.notEqual(edited.updatedAt, before_.updatedAt);
  await checkPlan(handlers, cookie, id);
  assert.ok((await detail(handlers, cookie, id)).plan.latest);
});

test("a check that was running during an edit does not count as current", async () => {
  const handlers = api();
  const { cookie } = await user();
  const id = await save(handlers, cookie);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  runner = async (input) => {
    entered.resolve();
    await release.promise;
    return report(input);
  };
  const running = checkPlan(handlers, cookie, id);
  await entered.promise;
  await edit(handlers, cookie, id, named("Edited"));
  release.resolve();
  assert.equal((await running).status, 200);
  const found = await detail(handlers, cookie, id);
  assert.equal(found.plan.latest, undefined);
  assert.equal(found.history.length, 1);
});

test("a failed check is stored as an error and hides the older good result", async () => {
  const handlers = api();
  const { cookie } = await user();
  const id = await save(handlers, cookie);
  await checkPlan(handlers, cookie, id);
  runner = async () => { throw new Error("secret provider text"); };
  // A fresh handler, so the answer does not come from the cache.
  const fresh = api();
  const failed = await checkPlan(fresh, cookie, id);
  assert.equal(failed.status, 200);
  const entry = await json(failed);
  assert.equal(entry.report, undefined);
  assert.match(entry.error, /could not complete/);
  assert.doesNotMatch(JSON.stringify(entry), /secret/);
  assert.equal((await detail(fresh, cookie, id)).plan.latest, undefined);

  runner = async (input) => report(input);
  await checkPlan(api(), cookie, id);
  assert.ok((await detail(fresh, cookie, id)).plan.latest);
  runner = async () => { throw new Error("down"); };
  await patch(fresh, cookie, id, { watched: true });
  await createCronHandler({ secret: () => "s", services: () => test_.services, run: runner })(
    request("GET", "/api/cron/daily", undefined, undefined, { authorization: "Bearer s" }));
  assert.equal((await detail(fresh, cookie, id)).plan.latest, undefined, "same revision, newest is an error");
});

test("a manual check shares the limits of /api/check, and a refusal is not stored", async () => {
  const handlers = api();
  const { cookie } = await user();
  const id = await save(handlers, cookie);
  const direct = () => handlers.direct(request("POST", "/api/check", cookie, plan));
  const first = await checkPlan(handlers, cookie, id);
  assert.equal(first.status, 200);
  assert.equal((await direct()).headers.get("x-factlock-cache"), "hit", "one cache for both");
  // 30 requests a minute for one visitor, from either address.
  for (let i = 2; i < 30; i++) assert.equal((await direct()).status, 200);

  const refused = await checkPlan(handlers, cookie, id);
  assert.equal(refused.status, 429);
  assert.ok(Number(refused.headers.get("retry-after")) > 0);
  assert.match((await json(refused)).error, /Too many/);
  assert.equal((await direct()).status, 429);
  assert.equal((await test_.db.query("select * from plan_check")).rows.length, 1);
});

test("refuses signed-out, foreign and malformed requests", async () => {
  const handlers = api();
  const { cookie } = await user();
  const id = await save(handlers, cookie);
  const path = `/api/plans/${id}`;

  for (const response of [
    await handlers.list(request("GET", "/api/plans")),
    await handlers.create(request("POST", "/api/plans", undefined, { plan })),
    await handlers.detail(request("GET", path), id),
    await handlers.change(request("PATCH", path, "better-auth.session_token=forged", { watched: true }), id),
    await handlers.remove(request("DELETE", path), id),
    await handlers.check(request("POST", `${path}/check`), id),
  ]) assert.equal(response.status, 401);

  const foreign = { origin: "https://attacker.example" };
  for (const response of [
    await handlers.create(request("POST", "/api/plans", cookie, { plan }, foreign)),
    await handlers.change(request("PATCH", path, cookie, { watched: true }, foreign), id),
    await handlers.remove(request("DELETE", path, cookie, undefined, foreign), id),
    await handlers.check(request("POST", `${path}/check`, cookie, undefined, foreign), id),
  ]) assert.equal(response.status, 403);

  for (const [body, status, headers] of [
    ['{"plan":', 400], ["null", 400], [{}, 400], [{ plan: { ...plan, name: "a\u0000b" } }, 400],
    [{ plan: { ...plan, name: "a\ud800" } }, 400], [{ plan }, 415, { "content-type": "text/plain" }],
    [" ".repeat(33_000), 413],
  ] as const) {
    const response = await handlers.create(request("POST", "/api/plans", cookie, body, headers));
    assert.equal(response.status, status);
    assert.equal(typeof (await json(response)).error, "string");
  }
  assert.equal((await patch(handlers, cookie, id, {})).status, 400);
  assert.equal((await patch(handlers, cookie, id, { watched: "yes" })).status, 400);

  for (const bad of ["1", "../x", "00000000-0000-0000-0000-00000000000g", "00000000-0000-0000-0000-000000000000"]) {
    assert.equal((await handlers.detail(request("GET", path, cookie), bad)).status, 404);
    assert.equal((await patch(handlers, cookie, bad, { watched: true })).status, 404);
    assert.equal((await checkPlan(handlers, cookie, bad)).status, 404);
  }
});

test("says who is signed in", async () => {
  const handlers = api();
  const { cookie } = await user("asha");
  const out = await handlers.account(request("GET", "/api/account"));
  assert.deepEqual(await json(out), { enabled: true, providers: ["github"], user: null });
  const signed = await handlers.account(request("GET", "/api/account", cookie));
  assert.deepEqual((await json(signed)).user, { name: "asha" });
});

test("accounts that are off answer as off", async () => {
  const off = () => undefined;
  const handlers = createAccountHandlers({ services: off, check: async () => assert.fail(), env });
  assert.deepEqual(await json(await handlers.account(request("GET", "/api/account"))), { enabled: false });
  assert.equal((await handlers.list(request("GET", "/api/plans"))).status, 503);
  assert.equal((await createAuthHandler(off)(request("GET", "/api/auth/get-session"))).status, 503);
});

test("a database failure answers 503 without the message", async () => {
  const fail = () => { throw new Error("postgres://user:hunter2@host"); };
  const broken = { db: { query: async () => fail() }, providers: [], auth: { api: { getSession: async () => fail() }, handler: async () => new Response("hunter2", { status: 500 }) } } as never;
  const handlers = createAccountHandlers({ services: () => broken, check: async () => assert.fail(), env });
  const cron = createCronHandler({ secret: () => "s", services: () => broken, run: async () => assert.fail() });
  for (const response of [
    await handlers.account(request("GET", "/api/account")),
    await handlers.list(request("GET", "/api/plans")),
    await cron(request("GET", "/api/cron/daily", undefined, undefined, { authorization: "Bearer s" })),
    await createAuthHandler(() => broken)(request("GET", "/api/auth/callback/github")),
    await createAuthHandler(fail)(request("GET", "/api/auth/callback/github")),
  ]) {
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.doesNotMatch(await response.text(), /hunter2/);
  }
});

test("the daily job needs its secret", async () => {
  const job = (secret: string | undefined, authorization?: string) =>
    createCronHandler({ secret: () => secret, services: () => test_.services, run: async () => assert.fail() })(
      request("GET", "/api/cron/daily", undefined, undefined, authorization ? { authorization } : {}));
  assert.equal((await job(undefined, "Bearer undefined")).status, 401);
  assert.equal((await job("", "Bearer ")).status, 401);
  assert.equal((await job("s")).status, 401);
  assert.equal((await job("s", "Bearer wrong")).status, 401);
  assert.equal((await job("s", "s")).status, 401);
  assert.equal((await job("s", "Bearer s")).status, 200);
});

async function watchedPlans(count: number) {
  const handlers = api();
  const ids: string[] = [];
  let cookie = "";
  for (let i = 0; i < count; i++) {
    if (i % MAX_WATCHED === 0) ({ cookie } = await user(`w${i}`));
    const id = await save(handlers, cookie, named(`W${i}`));
    await patch(handlers, cookie, id, { watched: true });
    ids.push(id);
  }
  return ids;
}

const daily = (handle: (request: Request) => Promise<Response>) =>
  handle(request("GET", "/api/cron/daily", undefined, undefined, { authorization: "Bearer s" })).then(json);

const key = "a4".repeat(32);
const hook = (id: string) => `https://discord.com/api/webhooks/123456789012345678/${id}-token`;

test("only owners can configure, replace, pause, test or remove a personal Discord webhook", async () => {
  const { id: userId, cookie } = await user("owner");
  const other = (await user("other")).cookie;
  const sent: { url: string; title: string }[] = [];
  const handlers = createAccountHandlers({
    services: () => test_.services, check: async () => assert.fail(),
    env: { ...env, FACTLOCK_DISCORD_ENCRYPTION_KEY: key },
    discordFetch: async (url, init) => {
      sent.push({ url: String(url), title: JSON.parse(String(init?.body)).embeds[0].title });
      return new Response(null, { status: String(url).includes("replacement") ? 502 : 204 });
    },
  });
  const id = await save(api(), cookie);
  const path = `/api/plans/${id}/discord`;
  const set = { enabled: true, webhookUrl: hook("original") };
  const action = (method: string, who?: string, body?: unknown) =>
    handlers.discord(request(method, path, who, body), id);
  assert.equal((await action("GET")).status, 401);
  for (const method of ["GET", "PATCH", "POST", "DELETE"])
    assert.equal((await action(method, other, method === "PATCH" ? set : undefined)).status, 404);
  const wrongOrigin = request("PATCH", path, cookie, set, { origin: "https://other.example" });
  assert.equal((await handlers.discord(wrongOrigin, id)).status, 403);
  assert.equal((await action("PATCH", cookie, { ...set, webhookUrl: "https://example.test/api/webhooks/123/secret" })).status, 400);
  assert.equal((await action("PATCH", cookie, { enabled: true })).status, 409);
  assert.deepEqual(await json(await action("PATCH", cookie, set)),
    { available: true, configured: true, enabled: true, ready: true, service: "discord" });
  const saved = await store.readDiscord(test_.db, userId, id);
  assert.match(saved?.webhook ?? "", /^v1\./);
  assert.doesNotMatch(saved?.webhook ?? "", /original-token|discord\.com/);
  assert.doesNotMatch(await (await action("GET", cookie)).text(), /original-token|v1\./);
  assert.equal((await action("POST", cookie)).status, 200);
  assert.deepEqual(sent, [{ url: hook("original") + "?wait=true", title: "[TEST] Discord connection" }]);
  assert.equal((await json(await action("PATCH", cookie, { enabled: false }))).enabled, false);
  assert.equal((await store.readDiscord(test_.db, userId, id))?.webhook, saved?.webhook);
  assert.equal((await json(await action("PATCH", cookie, { enabled: true }))).enabled, true);
  assert.equal((await action("PATCH", cookie, { ...set, webhookUrl: hook("replacement") })).status, 200);
  const failure = await action("POST", cookie);
  assert.equal(failure.status, 502);
  assert.doesNotMatch(await failure.text(), /replacement-token/);
  assert.equal(sent[1].url, hook("replacement") + "?wait=true");
  assert.deepEqual(await json(await action("DELETE", cookie)),
    { available: true, configured: false, enabled: false, ready: false, service: null });
  assert.deepEqual(await store.readDiscord(test_.db, userId, id), { enabled: false, webhook: null });
  assert.equal((await action("POST", cookie)).status, 409);
});

test("daily jobs isolate personal destinations and reserve one send, with a team-only fallback", async () => {
  const credentials = discordCredentials(key)!;
  const active: string[] = [];
  const team: string[] = [];
  async function add(name: string, destination?: string) {
    const { id: owner, cookie } = await user(name);
    const handlers = api();
    const id = await save(handlers, cookie, named(name));
    await patch(handlers, cookie, id, { watched: true });
    if (destination)
      await store.writeDiscord(test_.db, owner, id, true, credentials.seal(new URL(destination), owner, id));
    return { id, owner };
  }
  const one = await add("One", hook("one"));
  await add("Two", hook("two"));
  const fallback = await add("Team");
  const paused = await add("Paused", hook("paused"));
  const removed = await add("Removed", hook("removed"));
  const unreadable = await add("Unreadable");
  await add("Unapproved");
  const ciphertext = (await store.readDiscord(test_.db, one.owner, one.id))!.webhook;
  await store.writeDiscord(test_.db, unreadable.owner, unreadable.id, true, ciphertext);
  await store.writeDiscord(test_.db, paused.owner, paused.id, false);
  await store.writeDiscord(test_.db, removed.owner, removed.id, false, null);
  let broken = false;
  const job = createCronHandler({
    secret: () => "s", services: () => test_.services,
    run: async (input) => {
      const value = report(input);
      if (broken) value.results[0].status = "broken";
      return value;
    },
    personalDiscord: { credentials, send: async (url, init) => {
      active.push(`${JSON.parse(String(init?.body)).embeds[0].title}: ${url}`);
      return new Response(null, { status: 204 });
    } },
    discord: discordNotifications({
      FACTLOCK_DISCORD_WEBHOOK_URL: hook("team"),
      FACTLOCK_DISCORD_PLAN_IDS: [fallback.id, one.id, unreadable.id, paused.id, removed.id].join(","),
    }, undefined, async (_url, init) => {
      team.push(JSON.parse(String(init?.body)).embeds[0].title);
      return new Response(null, { status: 204 });
    }),
  });
  assert.equal((await daily(job)).checked, 7);
  assert.deepEqual(active, []);
  assert.deepEqual(team, []);
  await test_.db.query("update saved_plan set claimed_at = now() - interval '1 day'");
  broken = true;
  const runs = await Promise.all([daily(job), daily(job)]);
  assert.equal(runs[0].checked + runs[1].checked, 7);
  assert.deepEqual(active.sort(), [`One: ${hook("one")}?wait=true`, `Two: ${hook("two")}?wait=true`]);
  assert.deepEqual(team, ["Team"]);
  assert.equal((await test_.db.query("select * from plan_check where discord_attempted_at is not null")).rows.length, 3);
});

const slackHook = "https://hooks.slack.com/services/T0123ABC/B0456DEF/slackSecretToken123";

test("a Slack webhook is saved, tested and removed by its owner only, without showing its address", async () => {
  const { cookie } = await user("owner");
  const other = (await user("other")).cookie;
  const sent: { url: string; body: any }[] = [];
  let status = 200;
  const handlers = createAccountHandlers({
    services: () => test_.services, check: async () => assert.fail(),
    env: { ...env, FACTLOCK_DISCORD_ENCRYPTION_KEY: key },
    discordFetch: async (url, init) => {
      sent.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response("ok", { status });
    },
  });
  const id = await save(api(), cookie);
  const path = `/api/plans/${id}/discord`;
  const set = { enabled: true, webhookUrl: slackHook };
  const action = async (method: string, who: string, body?: unknown) => {
    const response = await handlers.discord(request(method, path, who, body), id);
    const text = await response.text();
    assert.doesNotMatch(text, /slackSecretToken123|T0123ABC|hooks\.slack\.com|v1\./);
    return { status: response.status, body: JSON.parse(text) };
  };
  const ready = { available: true, configured: true, enabled: true, ready: true, service: "slack" };
  assert.deepEqual((await action("PATCH", cookie, set)).body, ready);
  assert.deepEqual((await action("GET", cookie)).body, ready);
  for (const method of ["GET", "PATCH", "POST", "DELETE"])
    assert.equal((await action(method, other, method === "PATCH" ? set : undefined)).status, 404);
  assert.equal(sent.length, 0);
  assert.equal((await action("POST", cookie)).status, 200);
  assert.equal(sent[0].url, slackHook);
  assert.equal(sent[0].body.blocks[0].text.text, "[TEST] Slack connection");
  status = 404;
  const failure = await action("POST", cookie);
  assert.equal(failure.status, 502);
  assert.equal(failure.body.error, "Slack did not confirm delivery. Check the webhook in your channel.");
  assert.deepEqual((await action("DELETE", cookie)).body,
    { available: true, configured: false, enabled: false, ready: false, service: null });
});

test("the daily job sends one Slack message for a change and none without one", async () => {
  const credentials = discordCredentials(key)!;
  const { id: owner, cookie } = await user("slack");
  const handlers = api();
  const id = await save(handlers, cookie, named("Slack plan"));
  await patch(handlers, cookie, id, { watched: true });
  await store.writeDiscord(test_.db, owner, id, true, credentials.seal(new URL(slackHook), owner, id));
  const sent: { url: string; body: any }[] = [];
  let broken = false;
  const job = createCronHandler({
    secret: () => "s", services: () => test_.services,
    run: async (input) => {
      const value = report(input);
      if (broken) value.results[0].status = "broken";
      return value;
    },
    personalDiscord: { credentials, send: async (url, init) => {
      sent.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response("ok");
    } },
  });
  const nextDay = () => test_.db.query("update saved_plan set claimed_at = now() - interval '1 day'");
  await daily(job);
  await nextDay();
  await daily(job);
  assert.equal(sent.length, 0);
  await nextDay();
  broken = true;
  await daily(job);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, slackHook);
  assert.equal(sent[0].body.blocks[0].text.text, "Slack plan");
  await nextDay();
  await daily(job);
  assert.equal(sent.length, 1);
});

test("daily Discord delivery is allowlisted, follows stored history, and leaves failures in history", async (t) => {
  const [approved] = await watchedPlans(2);
  const log = t.mock.method(console, "warn", () => {});
  const sends: { title: string; value: string; storedStatus: string; claimed: boolean }[] = [];
  const discord = discordNotifications({
    FACTLOCK_DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks/123456789012345678/test-token",
    FACTLOCK_DISCORD_PLAN_IDS: approved,
  }, undefined, async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const { rows } = await test_.db.query(
      "select report, discord_attempted_at from plan_check where plan_id = $1 order by checked_at desc limit 1", [approved]);
    sends.push({ title: body.embeds[0].title, value: body.embeds[0].fields[0].value,
      storedStatus: rows[0].report.results[0].status, claimed: !!rows[0].discord_attempted_at });
    return new Response(null, { status: 503 });
  });
  const nextDay = () => test_.db.query("update saved_plan set claimed_at = now() - interval '1 day'");
  let phase: "holds" | "broken" | "failed" = "holds";
  const job = createCronHandler({
    secret: () => "s", services: () => test_.services, discord,
    run: async (input) => {
      if (phase === "failed") throw new Error("fixture failure");
      const value = report(input);
      value.results[0].status = phase;
      return value;
    },
  });
  assert.deepEqual(await daily(job), { checked: 2, failed: 0, left: 0 });
  assert.equal(sends.length, 0, "first reports are baselines");
  await nextDay();
  phase = "failed";
  assert.deepEqual(await daily(job), { checked: 0, failed: 2, left: 0 });
  assert.equal(sends.length, 0, "whole-run failures never send");
  await nextDay();
  phase = "broken";
  assert.deepEqual(await daily(job), { checked: 2, failed: 0, left: 0 });
  assert.equal(sends.length, 1, "failed runs are skipped when comparing and only the approved plan sends");
  assert.equal(sends[0].title, "W0");
  assert.match(sends[0].value, /Holds → Broken/);
  assert.equal(sends[0].storedStatus, "broken");
  assert.equal(sends[0].claimed, true);
  assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args), [["FactLock Discord delivery failed"]]);
  assert.deepEqual(await daily(job), { checked: 0, failed: 0, left: 0 });
  await nextDay();
  assert.deepEqual(await daily(job), { checked: 2, failed: 0, left: 0 });
  assert.equal(sends.length, 1, "an unchanged status does not repeat the alert");
  assert.equal((await test_.db.query("select * from plan_check")).rows.length, 8);
});

test("a stored daily check can only be claimed for Discord delivery once", async () => {
  await watchedPlans(1);
  const claim = await store.claimDuePlan(test_.db);
  assert.ok(claim);
  assert.equal(await store.claimDiscordDelivery(test_.db, claim), false);
  await store.recordCheck(test_.db, claim, "daily", { report: report(claim.plan) });
  assert.deepEqual((await Promise.all([
    store.claimDiscordDelivery(test_.db, claim),
    store.claimDiscordDelivery(test_.db, claim),
  ])).sort(), [false, true]);
});

test("two daily runs started together on one connection skip claimed plans, and a failure or a hang stops nothing", async () => {
  await watchedPlans(5);
  const seen: string[] = [];
  let active = 0;
  let most = 0;
  const run = async (input: Plan) => {
    seen.push(input.name);
    most = Math.max(most, ++active);
    await new Promise((done) => setTimeout(done, 5));
    active--;
    if (input.name === "W1") throw new Error("boom");
    if (input.name === "W2") await new Promise(() => {});
    return report(input);
  };
  const job = createCronHandler({ secret: () => "s", services: () => test_.services, run, timeoutMs: 100 });
  const results = await Promise.all([daily(job), daily(job)]);
  assert.deepEqual(seen.sort(), ["W0", "W1", "W2", "W3", "W4"]);
  assert.ok(most <= 4);
  assert.equal(results[0].checked + results[1].checked, 3);
  assert.equal(results[0].failed + results[1].failed, 2);
  assert.deepEqual(await daily(job), { checked: 0, failed: 0, left: 0 });

  await test_.db.query("update saved_plan set claimed_at = now() - interval '1 day'");
  seen.length = 0;
  assert.equal((await daily(job)).checked, 3, "they are due again the next day");
});

test("the daily job starts nothing after its time budget and takes the longest-waiting first", async () => {
  await watchedPlans(5);
  await test_.db.query(
    "update saved_plan set claimed_at = now() - (case plan->>'name' when 'W3' then 9 when 'W4' then 8 else 2 end) * interval '1 day'");
  let time = 0;
  const seen: string[] = [];
  const job = createCronHandler({
    secret: () => "s", services: () => test_.services, now: () => time,
    run: async (input) => { seen.push(input.name); await new Promise((done) => setTimeout(done, 20)); time = 200_000; return report(input); },
  });
  assert.deepEqual(await daily(job), { checked: 2, failed: 0, left: 3 });
  assert.deepEqual(seen.sort(), ["W3", "W4"]);
});

test("a manual check always runs anew, so a cached answer never outranks a newer daily check", async () => {
  const handlers = api();
  const { cookie } = await user();
  const id = await save(handlers, cookie);
  await patch(handlers, cookie, id, { watched: true });
  let status: "holds" | "broken" = "holds";
  runner = async (input) => {
    const made = report(input);
    made.results.forEach((result) => (result.status = status));
    return made;
  };
  await checkPlan(handlers, cookie, id);
  // /api/check now has "holds" in its cache.
  status = "broken";
  await createCronHandler({ secret: () => "s", services: () => test_.services, run: runner })(
    request("GET", "/api/cron/daily", undefined, undefined, { authorization: "Bearer s" }));

  const manual = await json(await checkPlan(handlers, cookie, id));
  assert.equal(manual.report.results[0].status, "broken");
  assert.equal((await detail(handlers, cookie, id)).plan.latest.counts.broken, 1);

  runner = async () => { throw new Error("down"); };
  assert.ok((await json(await checkPlan(handlers, cookie, id))).error, "not the cached success");
  assert.equal((await detail(handlers, cookie, id)).plan.latest, undefined);
});

test("a manual check does not join a run that was already going, and still counts against the limits", async () => {
  const handlers = api();
  const { cookie } = await user();
  const id = await save(handlers, cookie);
  const release = Promise.withResolvers<void>();
  let runs = 0;
  runner = async (input) => {
    if (++runs === 1) await release.promise;
    return report(input);
  };
  const earlier = handlers.direct(request("POST", "/api/check", cookie, plan));
  while (runs < 1) await new Promise((done) => setTimeout(done, 5));
  const manual = checkPlan(handlers, cookie, id);
  await new Promise((done) => setTimeout(done, 50));
  assert.equal(runs, 2);
  release.resolve();
  assert.equal((await manual).status, 200);
  await earlier;
  for (let i = 2; i < 6; i++) assert.equal((await checkPlan(handlers, cookie, id)).status, 200);
  assert.equal((await checkPlan(handlers, cookie, id)).status, 429, "six new runs a minute");
});

/** As if time had passed since the plan was last saved and checked. */
const age = (claimed: string) => test_.db.query(
  `with old as (update plan_check set checked_at = now() - interval '1 day' returning 1)
   update saved_plan set updated_at = now() - interval '2 days', claimed_at = now() - $1::interval`, [claimed]);

test("a daily check that never saved an answer hides the older result", async () => {
  const handlers = api();
  const { cookie } = await user();
  const id = await save(handlers, cookie);
  await checkPlan(handlers, cookie, id);

  await age("1 minute");
  let saved = (await detail(handlers, cookie, id)).plan;
  assert.ok(saved.latest, "it may still be running");
  assert.equal(saved.missed, undefined);

  await age("10 minutes");
  saved = (await detail(handlers, cookie, id)).plan;
  assert.equal(saved.latest, undefined);
  assert.ok(Date.parse(saved.missed) < Date.now() - 9 * 60_000);

  await checkPlan(api(), cookie, id);
  saved = (await detail(handlers, cookie, id)).plan;
  assert.ok(saved.latest);
  assert.equal(saved.missed, undefined);

  await age("10 minutes");
  const edited = await json(await edit(handlers, cookie, id, named("Edited")));
  assert.equal(edited.missed, undefined, "the edit came after that run");
});

test("a change made from an older version is refused and changes nothing", async () => {
  const handlers = api();
  const { cookie } = await user();
  const id = await save(handlers, cookie);
  const opened = (await detail(handlers, cookie, id)).plan.revision;
  assert.equal(opened, 1);
  const first = await json(await patch(handlers, cookie, id, { plan: named("Phone"), revision: opened }));
  assert.equal(first.revision, 2);

  for (const revision of [opened, 3]) {
    const response = await patch(handlers, cookie, id, { plan: named("Laptop"), revision, watched: true });
    assert.equal(response.status, 409);
    assert.match((await json(response)).error, /changed somewhere else/);
  }
  const saved = (await detail(handlers, cookie, id)).plan;
  assert.deepEqual([saved.name, saved.revision, saved.watched], ["Phone", 2, false]);

  for (const revision of [undefined, "2", 2.5, 0, 2 ** 31])
    assert.equal((await patch(handlers, cookie, id, { plan: named("Laptop"), revision })).status, 400, String(revision));
});

test("many failures never remove the newest good check", async () => {
  const handlers = api();
  const { cookie, id: userId } = await user();
  const id = await save(handlers, cookie);
  await checkPlan(handlers, cookie, id);
  for (let i = 0; i < MAX_HISTORY + 2; i++) {
    const start = await store.startCheck(test_.db, userId, id);
    await store.recordCheck(test_.db, start!, "daily", { error: `run ${i}` });
  }
  const { history } = await detail(handlers, cookie, id);
  assert.equal(history.length, MAX_HISTORY);
  assert.ok(history.at(-1).report);
  assert.equal(history[0].error, `run ${MAX_HISTORY + 1}`);
});

test("the daily job saves once more after a database error, without a second row", async () => {
  await watchedPlans(1);
  let failures = 0;
  // Fails once after the check is saved, as a lost reply would.
  const db = {
    async query(text: string, params?: unknown[]) {
      const result = await test_.db.query(text, params);
      if (text.startsWith("insert into plan_check") && failures++ === 0) throw new Error("lost");
      return result;
    },
  };
  const job = createCronHandler({
    secret: () => "s", services: () => ({ ...test_.services, db }), run: async (input) => report(input),
  });
  assert.deepEqual(await daily(job), { checked: 1, failed: 0, left: 0 });
  assert.equal(failures, 2);
  assert.equal((await test_.db.query("select * from plan_check")).rows.length, 1);
});

test("the daily job clears expired sign-ins and sessions, and a failure to do so changes nothing", async () => {
  await user();
  await user("b");
  await test_.db.query(`insert into "verification" (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
    values ('old', 'a', 'v', now() - interval '1 minute', now(), now()),
           ('new', 'b', 'v', now() + interval '1 hour', now(), now())`);
  await test_.db.query(`update "session" set "expiresAt" = now() - interval '1 minute'
    where id = (select id from "session" limit 1)`);
  const job = (db = test_.db) => daily(createCronHandler({
    secret: () => "s", services: () => ({ ...test_.services, db }), run: async () => assert.fail(),
  }));
  const failing = {
    async query(text: string, params?: unknown[]) {
      if (text.startsWith("delete from")) throw new Error("no");
      return test_.db.query(text, params);
    },
  };
  assert.deepEqual(await job(failing), { checked: 0, failed: 0, left: 0 });
  assert.deepEqual(await job(), { checked: 0, failed: 0, left: 0 });
  assert.deepEqual((await test_.db.query('select id from "verification"')).rows, [{ id: "new" }]);
  assert.equal((await test_.db.query('select * from "session"')).rows.length, 1);
  await test_.db.query('delete from "verification"');
});

test("deleting the user removes their plans and checks", async () => {
  const handlers = api();
  const { cookie } = await user();
  const id = await save(handlers, cookie);
  await checkPlan(handlers, cookie, id);
  const remove = () => createAuthHandler(() => test_.services)(request("POST", "/api/auth/delete-user", cookie, {}));

  // A sign-in older than a day must be renewed first, and the page knows this code.
  await test_.db.query(`update "session" set "createdAt" = now() - interval '3 days'`);
  const stale = await remove();
  assert.equal(stale.status, 400);
  assert.equal((await json(stale)).code, "SESSION_EXPIRED");
  assert.equal((await test_.db.query("select * from saved_plan")).rows.length, 1);

  await test_.db.query(`update "session" set "createdAt" = now()`);
  const response = await remove();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  for (const table of ['"user"', '"session"', '"account"', "saved_plan", "plan_check"])
    assert.equal((await test_.db.query(`select * from ${table}`)).rows.length, 0, table);
});
