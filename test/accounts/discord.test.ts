import assert from "node:assert/strict";
import { test } from "node:test";
import { discordNotifications, discordSummary, discordWebhook } from "../../src/accounts/discord.ts";
import { discordCredentials } from "../../src/accounts/discord-credentials.ts";
import type { Status } from "../../src/types.ts";
import { plan, report } from "./helpers.ts";

const id = "12345678-1234-1234-1234-123456789abc";
const webhook = "https://discord.com/api/webhooks/123456789012345678/test-token";
const config = { FACTLOCK_DISCORD_WEBHOOK_URL: webhook, FACTLOCK_DISCORD_PLAN_IDS: ` , ${id.toUpperCase()}, invalid ` };

test("encrypted webhooks are randomized and bound to their owner and plan", () => {
  assert.equal(discordCredentials("not-a-key"), undefined);
  const credentials = discordCredentials("01".repeat(32))!;
  const sealed = credentials.seal(new URL(webhook), "owner", id);
  assert.notEqual(credentials.seal(new URL(webhook), "owner", id), sealed);
  assert.equal(credentials.open(sealed, "owner", id.toUpperCase()), webhook);
  assert.equal(credentials.open(sealed, "other", id), undefined);
  assert.equal(credentials.open(sealed, "owner", "other-plan"), undefined);
  assert.equal(discordCredentials("02".repeat(32))?.open(sealed, "owner", id), undefined);
  const value = Buffer.from(sealed.slice(3), "base64url");
  value[28] ^= 1;
  assert.equal(credentials.open("v1." + value.toString("base64url"), "owner", id), undefined);
});

function result(status: Status, actual?: number) {
  const output = report(plan);
  output.results[0] = { ...output.results[0], status, actual, unit: "INR" };
  return output;
}

test("only status transitions trigger an embed and all meaningful changes are described", () => {
  const cases: [Status, Status, RegExp][] = [
    ["holds", "broken", /Holds → Broken/],
    ["holds", "at_risk", /Holds → At risk/],
    ["broken", "holds", /Broken → Holds · Recovered/],
    ["broken", "at_risk", /Broken → At risk · Recovered/],
    ["at_risk", "holds", /At risk → Holds · Recovered/],
    ["holds", "unchecked", /Holds → Unchecked · Now unavailable/],
    ["unchecked", "holds", /Unchecked → Holds · Available again/],
    ["unchecked", "broken", /Unchecked → Broken · Available again/],
  ];
  for (const [from, to, message] of cases) {
    const found = discordSummary(result(to, 93.57), result(from, 80));
    assert.match(found?.embeds[0].fields[0].value ?? "", message);
  }
  assert.equal(discordSummary(result("holds", 80), undefined), undefined);
  for (const status of ["holds", "at_risk", "broken", "unchecked"] as const)
    assert.equal(discordSummary(result(status, 80), result(status, 81)), undefined);
});

test("groups changes, formats evidence and thresholds, and links to a protected plan page", () => {
  const before = result("holds", 80);
  const current = result("broken", 93.57);
  const second = { ...plan.assumptions[0], id: "availability", statement: "Second assumption" };
  before.plan = { ...plan, assumptions: [...plan.assumptions, second] };
  current.plan = { ...before.plan, parts: [{ id: "budget", name: "Currency budget", dependsOn: [plan.assumptions[0].id] }] };
  current.affected = [{ partId: "budget", because: [plan.assumptions[0].id] }];
  before.results.push({ ...before.results[0], assumptionId: second.id });
  current.results.push({ ...current.results[0], assumptionId: second.id, status: "unchecked" });
  const output = discordSummary(current, before, { planId: id, baseURL: "https://app.example" });
  assert.ok(output);
  assert.deepEqual(output.allowed_mentions, { parse: [] });
  assert.equal(output.embeds.length, 1);
  const [embed] = output.embeds;
  assert.equal(embed.author.name, "FactLock");
  assert.equal(embed.title, current.plan.name);
  assert.equal(embed.timestamp, current.checkedAt);
  assert.match(embed.description, /2 assumption status changes.*\n.*Currency budget/);
  assert.equal(embed.url, `https://app.example/plans/${id}`);
  assert.match(embed.fields[0].value, /Previous: 80 INR · Current: 93.57 INR\nThreshold: <= 86 INR/);
  assert.match(embed.fields[1].value, /Current: Unavailable/);
  const test = discordSummary(current, before, { test: true, planId: id, baseURL: "https://app.example" });
  assert.match(test?.embeds[0].title ?? "", /^\[TEST\]/);
  assert.equal(test?.embeds[0].url, undefined);
});

test("bounds the embed and suppresses mentions for long supplied labels", () => {
  const long = "@everyone " + "😀".repeat(250);
  const assumptions = Array.from({ length: 10 }, (_, index) => ({ ...plan.assumptions[0], id: `assumption${index}`, statement: long }));
  const input = { ...plan, name: long, assumptions };
  const before = report(input);
  const current = report(input);
  current.results.forEach((check) => Object.assign(check, { status: "broken", actual: long, unit: long }));
  const output = discordSummary(current, before);
  assert.ok(output);
  const [embed] = output.embeds;
  assert.ok(embed.title.length <= 256);
  assert.ok(embed.description.length <= 4096);
  assert.equal(embed.fields.length, 10);
  assert.ok(embed.fields.every(({ name, value }) => name.length <= 256 && value.length <= 1024));
  const fieldText = embed.fields.map(({ name, value }) => name + value).join("");
  assert.ok((embed.title + embed.description + embed.author.name + fieldText).length <= 6000);
  assert.ok(fieldText.isWellFormed());
  assert.deepEqual(output.allowed_mentions, { parse: [] });
});

test("uses the matching earlier reading after an ID change and skips changed thresholds", () => {
  const previous = result("holds", 80);
  const current = result("broken", 93);
  current.plan = { ...plan, assumptions: [{ ...plan.assumptions[0], id: "recreated" }] };
  current.results[0].assumptionId = "recreated";
  assert.match(discordSummary(current, previous)?.embeds[0].fields[0].value ?? "", /Previous: 80 INR/);
  current.plan.assumptions[0].limit = { op: "<=", value: 90 };
  assert.equal(discordSummary(current, previous), undefined);
});

test("requires a canonical Discord webhook and an explicit plan allowlist", () => {
  assert.equal(discordNotifications({}), undefined);
  assert.equal(discordNotifications({ ...config, FACTLOCK_DISCORD_PLAN_IDS: "invalid" }), undefined);
  for (const invalid of ["https://elsewhere.example" + new URL(webhook).pathname, webhook + "?wait=true",
    webhook.replace("https:", "http:"), webhook.replace("discord.com", "other@discord.com")])
    assert.equal(discordWebhook(invalid), undefined);
  const delivery = discordNotifications(config);
  assert.ok(delivery?.allows(id));
  assert.equal(delivery?.allows("00000000-0000-0000-0000-000000000000"), false);
});

test("posts once, with a timeout and no redirects, and isolates both HTTP and network failures", async () => {
  const output = discordSummary(result("broken", 93), result("holds", 80))!;
  for (const status of [200, 429, "network"] as const) {
    let count = 0;
    const send = discordWebhook(webhook, async (target, options) => {
      count++;
      assert.equal(String(target), webhook + "?wait=true");
      assert.equal(options?.method, "POST");
      assert.equal(options?.redirect, "error");
      assert.ok(options?.signal instanceof AbortSignal);
      assert.deepEqual(JSON.parse(String(options?.body)), output);
      if (status === "network") throw new Error(webhook);
      return new Response("ignored", { status });
    });
    assert.equal(await send?.(output), status === 200);
    assert.equal(count, 1);
  }
  let called = false;
  const send = discordWebhook(webhook, async () => { called = true; return new Response(null); });
  output.embeds[0].title = "test-token";
  assert.equal(await send?.(output), false);
  assert.equal(called, false);
});
