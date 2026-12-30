import assert from "node:assert/strict";
import { test } from "node:test";
import { badgeResponse, rememberBadge } from "../../app/api/badge/badge.ts";
import { GET } from "../../app/api/badge/route.ts";
import { REPORT_MAX_BYTES, STALE_MS } from "../../app/api/badge/report.ts";

const now = Date.parse("2026-12-31T12:00:00.000Z");
const repository = "Owner/project";
const CACHED = "public, max-age=60, s-maxage=60";
const report = {
  version: 1,
  checkedAt: new Date(now - 3_600_000).toISOString(),
  results: ["holds", "broken", "at_risk", "unchecked"],
};

const reply = (response: () => Response): typeof fetch => async () => response();
const SKEW_MS = 5 * 60_000;
const json = (value: unknown = report) => reply(() => Response.json(value));

test("renders the status breakdown and date from the fixed GitHub file", async () => {
  const fake: typeof fetch = async (url, init) => {
    assert.equal(url, "https://raw.githubusercontent.com/Owner/project/main/factlock-results.json");
    assert.equal(init?.redirect, "error");
    assert.ok(init?.signal instanceof AbortSignal);
    return Response.json(report);
  };
  const response = await badgeResponse(fake, repository, () => now);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^image\/svg\+xml/);
  assert.equal(response.headers.get("cache-control"), CACHED);
  const svg = await response.text();
  assert.match(svg, /FactLock: 1 of 4 hold \| 1 broken \| 1 at risk \| 1 unchecked/);
  assert.match(svg, /Checked 2026-12-31 UTC/);
  assert.match(svg, /#b32236/);
});

test("uses green for all holds and amber for at-risk or unchecked results", async () => {
  for (const [results, color] of [
    [["holds", "holds"], "#16724c"], [["holds", "at_risk"], "#8a5600"], [["unchecked"], "#8a5600"],
  ] as const) {
    const response = await badgeResponse(json({ ...report, results }), repository, () => now);
    assert.ok((await response.text()).includes(color));
  }
});

test("treats reports older than 36 hours as stale while keeping the last checked date", async () => {
  const fake = json({ ...report, checkedAt: new Date(now - STALE_MS).toISOString() });
  const boundary = await badgeResponse(fake, repository, () => now);
  assert.match(await boundary.text(), /1 of 4 hold/);
  assert.equal(boundary.headers.get("cache-control"), "no-store");
  const past = await badgeResponse(fake, repository, () => now + 1);
  assert.match(await past.text(), /Stale report.*Checked 2026-12-30 UTC/);
  assert.equal(past.headers.get("cache-control"), CACHED);
});

test("handles missing reports and upstream failures with neutral badges", async () => {
  for (const [fake, message] of [
    [reply(() => new Response(null, { status: 404 })), /No report yet/],
    [reply(() => new Response(null, { status: 429 })), /Report unavailable/],
    [async () => { throw new Error("private network detail"); }, /Report unavailable/],
  ] as const) {
    const response = await badgeResponse(fake, repository, () => now);
    const svg = await response.text();
    assert.match(svg, message);
    assert.doesNotMatch(svg, /private network detail/);
    assert.equal(response.headers.get("cache-control"), CACHED);
  }
});

test("rejects malformed, empty, future, oversized and injected reports", async () => {
  for (const value of [
    null, [], {}, { ...report, version: 2 }, { ...report, checkedAt: "2026-02-31T00:00:00.000Z" },
    { ...report, checkedAt: new Date(now + SKEW_MS + 1).toISOString() }, { ...report, results: [] },
    { ...report, results: Array(11).fill("holds") }, { ...report, results: ["<script>unsafe</script>"] },
  ]) {
    const response = await badgeResponse(json(value), repository, () => now);
    const svg = await response.text();
    assert.match(svg, /Invalid report/);
    assert.doesNotMatch(svg, /<script>/);
  }
  const malformed = await badgeResponse(reply(() => new Response("{")), repository, () => now);
  assert.match(await malformed.text(), /Invalid report/);
  const oversized = await badgeResponse(reply(() => new Response(" ".repeat(REPORT_MAX_BYTES + 1))), repository, () => now);
  assert.match(await oversized.text(), /Report unavailable/);
});

test("rejects unsafe repository config and ignores visitor-supplied addresses", async (t) => {
  const unexpected: typeof fetch = async () => assert.fail("Unexpected fetch");
  for (const invalid of ["https://example.com/repo", "owner/..", "owner/repo/other", "owner/repo?evil", "owner/repo%2fthing"]) {
    const response = await badgeResponse(unexpected, invalid, () => now);
    assert.match(await response.text(), /Report unavailable/);
  }
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.match(url, /^https:\/\/raw\.githubusercontent\.com\/[\w.-]+\/[\w.-]+\/main\/factlock-results\.json$/);
    return new Response(null, { status: 404 });
  });
  const response = await Reflect.apply(GET, undefined, [
    new Request("https://site.example/api/badge?url=https://evil.example&repo=evil/repo"),
  ]) as Response;
  assert.match(await response.text(), /No report yet/);
});

const failed = { version: 1, checkedAt: report.checkedAt, failed: true };

test("shows a failed check in the warning colour until it goes stale", async () => {
  const response = await badgeResponse(json(failed), repository, () => now);
  const svg = await response.text();
  assert.match(svg, /FactLock: Last check failed.*Checked 2026-12-31 UTC/);
  assert.match(svg, /#8a5600/);
  const stale = await badgeResponse(json(failed), repository, () => now + STALE_MS);
  assert.match(await stale.text(), /Stale report/);
});

test("never reads a report that mentions failure in any other shape", async () => {
  for (const value of [
    { ...failed, failed: false }, { ...failed, failed: "true" }, { ...failed, results: ["holds"] },
    { ...report, failed: false }, { ...failed, extra: 1 }, { ...failed, checkedAt: "today" },
  ]) {
    const response = await badgeResponse(json(value), repository, () => now);
    assert.match(await response.text(), /Invalid report/, JSON.stringify(value));
  }
});

test("accepts a report up to 5 minutes ahead of our clock and treats it as new", async () => {
  const ahead = json({ ...report, checkedAt: new Date(now + SKEW_MS).toISOString() });
  const response = await badgeResponse(ahead, repository, () => now);
  assert.match(await response.text(), /1 of 4 hold/);
  assert.equal(response.headers.get("cache-control"), CACHED);
});

function counted(reply: () => Response) {
  const calls = { count: 0 };
  const fake: typeof fetch = async () => { calls.count++; return reply(); };
  return { calls, fake };
}

test("shares one GitHub request between visits for a minute, failures included", async () => {
  for (const reply of [() => Response.json(report), () => new Response(null, { status: 429 })]) {
    const { calls, fake } = counted(reply);
    let time = now;
    const serve = rememberBadge(fake, () => time, repository);
    const both = await Promise.all([serve(), serve()]);
    assert.equal(calls.count, 1);
    assert.equal(await both[0].text(), await both[1].text());
    time = now + 59_999;
    assert.equal((await serve()).headers.get("cache-control"), CACHED);
    assert.equal(calls.count, 1);
    time = now + 60_000;
    await serve();
    assert.equal(calls.count, 2);
  }
});

test("never remembers a badge past the moment its report becomes stale", async () => {
  const { calls, fake } = counted(() =>
    Response.json({ ...report, checkedAt: new Date(now + 10_000 - STALE_MS).toISOString() }));
  let time = now;
  const serve = rememberBadge(fake, () => time, repository);
  assert.equal((await serve()).headers.get("cache-control"), "public, max-age=10, s-maxage=10");
  time = now + 9_500;
  assert.equal((await serve()).headers.get("cache-control"), "no-store");
  assert.equal(calls.count, 1);
  time = now + 10_001;
  assert.match(await (await serve()).text(), /Stale report/);
  assert.equal(calls.count, 2);
});

test("the route serves visits from memory", async (t) => {
  // Another copy of the route, so no other test has filled its memory.
  const route: typeof import("../../app/api/badge/route.ts") =
    await import("../../app/api/badge/route.ts?memory" as string);
  const fake = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 404 }));
  await route.GET();
  await route.GET();
  assert.equal(fake.mock.callCount(), 1);
});
