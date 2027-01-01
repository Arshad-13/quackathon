import assert from "node:assert/strict";
import { test } from "node:test";
import { discordConnectionTest, discordNotifications, discordSummary } from "../../src/accounts/discord.ts";
import { discordCredentials } from "../../src/accounts/discord-credentials.ts";
import { slackPayload, slackUrl, webhookSender } from "../../src/accounts/slack.ts";
import { plan, report } from "./helpers.ts";

const id = "12345678-1234-1234-1234-123456789abc";
const path = "/services/T0123ABC/B0456DEF/slackSecretToken123";
const webhook = "https://hooks.slack.com" + path;

function changed(name: string, statements: string[], options = {}) {
  const assumptions = statements.map((statement, index) => ({ ...plan.assumptions[0], id: `a${index}`, statement }));
  const input = { ...plan, name, assumptions };
  const before = report(input);
  const current = report(input);
  current.results.forEach((check) => Object.assign(check, { status: "broken" }));
  return discordSummary(current, before, options)!;
}

test("accepts only Slack incoming webhook addresses", () => {
  assert.equal(slackUrl(`  ${webhook} `)?.href, webhook);
  for (const invalid of [undefined, "", webhook.replace("https:", "http:"), "https://slack.com" + path,
    "https://hooks.slack.com.evil.test" + path, "https://user@hooks.slack.com" + path,
    "https://user:pass@hooks.slack.com" + path, "https://hooks.slack.com:8443" + path, webhook + "?a=1",
    webhook + "#a", webhook + "/extra", webhook + "/", "https://hooks.slack.com/workflows/T0123ABC/A1/2/abc",
    "https://hooks.slack.com/triggers/T0123ABC/1/abc", "https://hooks.slack.com/services/t0123/B0456DEF/abc",
    "https://hooks.slack.com/services/T0123ABC/X0456/abc", webhook + "a".repeat(512)])
    assert.equal(slackUrl(invalid), undefined, invalid);
  const credentials = discordCredentials("01".repeat(32))!;
  assert.equal(credentials.open(credentials.seal(new URL(webhook), "owner", id), "owner", id), webhook);
  // The team destination stays Discord only.
  assert.equal(discordNotifications({ FACTLOCK_DISCORD_WEBHOOK_URL: webhook, FACTLOCK_DISCORD_PLAN_IDS: id }), undefined);
});

test("keeps supplied text in plain text and escapes the fallback", () => {
  const name = "<!channel> & @here *plan*";
  const statement = "<!everyone> <https://evil.test|click> _me_";
  const output = slackPayload(changed(name, [statement], { planId: id, baseURL: "https://app.example" }));
  assert.equal(output.text, "&lt;!channel&gt; &amp; @here *plan*\n1 assumption status change");
  assert.equal(output.unfurl_links, false);
  assert.equal(output.unfurl_media, false);
  const [header, description, change, link] = output.blocks;
  assert.equal(header.type, "header");
  assert.deepEqual(header.text, { type: "plain_text", text: name, emoji: false });
  assert.match(description.text.text, /1 assumption status change\nAffected plan components/);
  assert.equal(change.text.type, "plain_text");
  assert.ok(change.text.text.startsWith(statement + "\nHolds → Broken"));
  assert.deepEqual(link.text, { type: "mrkdwn", text: `<https://app.example/plans/${id}|Open the plan in FactLock>` });
  const markup = output.blocks.filter(({ text }) => text.type !== "plain_text");
  assert.deepEqual(markup, [link]);
  assert.equal(slackPayload(discordConnectionTest("Slack")).blocks.length, 2);
});

test("stays within Slack's limits for long changes", () => {
  const long = "😀".repeat(2000);
  const input = changed(long, Array.from({ length: 10 }, () => long));
  input.embeds[0].description = long;
  input.embeds[0].fields[0].value = long;
  const output = slackPayload(input);
  assert.ok(output.blocks.length <= 50);
  assert.equal(output.blocks.length, 12);
  assert.ok(output.blocks[0].text.text.length <= 150);
  assert.ok(output.blocks.every(({ text }) => text.text.length <= 3000 && text.text.isWellFormed()));
});

test("posts to Slack once, without adding a query, and refuses to send the token", async () => {
  const output = changed("Plan", ["Statement"]);
  for (const status of [200, 404, "network"] as const) {
    let count = 0;
    const send = webhookSender(webhook, async (target, options) => {
      count++;
      assert.equal(String(target), webhook);
      assert.equal(options?.method, "POST");
      assert.equal(options?.redirect, "error");
      assert.ok(options?.signal instanceof AbortSignal);
      assert.deepEqual(JSON.parse(String(options?.body)), slackPayload(output));
      if (status === "network") throw new Error(webhook);
      return new Response("ok", { status });
    });
    assert.equal(await send?.(output), status === 200);
    assert.equal(count, 1);
  }
  let called = false;
  const send = webhookSender(webhook, async () => { called = true; return new Response(null); });
  output.embeds[0].title = "slackSecretToken123";
  assert.equal(await send?.(output), false);
  assert.equal(called, false);
});
