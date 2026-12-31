import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { runPlan } from "../../src/engine/index.ts";
import type { RunOptions } from "../../src/engine/run.ts";
import { createCheckHandler } from "../../src/server/check-handler.ts";
import { loadSample } from "../../src/samples/load.ts";
import type { Plan, PlanReport } from "../../src/types.ts";

const date = "2026-12-30";
const now = "2026-12-30T12:00:00.000Z";
const dates = [date, "2026-12-31", "2027-01-01"];
const pune = loadSample("place-pune");
const mumbai = loadSample("place-mumbai");
const weather = loadSample("weather");
const paper = loadSample("paper-ok");
const retracted = loadSample("paper-retracted");
const company = loadSample("company-active");
const road = loadSample("road-distance");
const rate = loadSample("exchange-rate");
const clean = loadSample("package-no-vulnerabilities");
const missing = loadSample("package-missing");

type Call = Parameters<RunOptions["router"]["call"]>[0];
type Reply = { routeId: string; body: unknown; matches?: (call: Call) => boolean };

function example(name: string, target?: string): Plan {
  const plan: Plan = JSON.parse(readFileSync(new URL(`../../examples/${name}.json`, import.meta.url), "utf8"));
  if (target) {
    // Isolate one assumption so unrelated provider calls cannot hide a regression.
    plan.assumptions = [assumption(plan, target)];
    const parts = new Set([target]);
    for (const part of plan.parts) {
      if (part.dependsOn.every((id) => parts.has(id))) parts.add(part.id);
    }
    plan.parts = plan.parts.filter(({ id }) => parts.has(id));
  }
  return plan;
}

function assumption(plan: Plan, id: string) {
  const found = plan.assumptions.find((item) => item.id === id);
  assert.ok(found, id);
  return found;
}

async function verify(t: TestContext, plan: Plan, replies: Reply[], expectedCalls: string[]) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  return submit(plan, replies, expectedCalls);
}

async function submit(plan: Plan, replies: Reply[], expectedCalls: string[]) {
  const calls: Call[] = [];
  const unexpected: Call[] = [];
  const searches: string[] = [];
  const router: RunOptions["router"] = {
    async findRoutes(need) {
      searches.push(need);
      return [...new Set(replies.map(({ routeId }) => routeId))]
        .map((routeId) => ({ routeId, service: routeId.split(":")[0] }));
    },
    async call<T>(call: Call) {
      calls.push(call);
      const reply = replies.find(({ routeId, matches }) => routeId === call.routeId && (!matches || matches(call)));
      if (!reply) {
        unexpected.push(call);
        throw new Error("Unexpected provider call");
      }
      return { routeId: call.routeId, status: 200, body: reply.body as T, truncated: false, attempts: 1 };
    },
  };
  const origin = "https://app.example";
  const handler = createCheckHandler((validated) => runPlan(validated, router), { env: { FACTLOCK_ORIGINS: origin } });
  const response = await handler(new Request(`${origin}/api/check`, {
    method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(plan),
  }));
  assert.deepEqual(unexpected, []);
  assert.deepEqual(calls.map(({ routeId }) => routeId).sort(), [...expectedCalls].sort());
  assert.ok(calls.every(({ idempotent }) => idempotent));
  if (expectedCalls.length === 0) assert.deepEqual(searches, []);
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  const report = body as PlanReport;
  assert.deepEqual(report.plan, plan);
  assert.equal(report.checkedAt, now);
  assert.deepEqual(report.results.map(({ assumptionId }) => assumptionId), plan.assumptions.map(({ id }) => id));
  assert.deepEqual(report.results.flatMap(({ trace }) => trace.filter(({ action }) => action === "execute")
    .map(({ routeId, outcome }) => {
      assert.equal(outcome, "ok");
      return routeId;
    })).sort(), [...expectedCalls].sort());
  return { report, calls };
}

function result(report: PlanReport, id: string) {
  const found = report.results.find(({ assumptionId }) => assumptionId === id);
  assert.ok(found, id);
  assert.equal(found.checkedAt, now);
  return found;
}

function unchecked(report: PlanReport, id: string, reason: RegExp) {
  const reading = result(report, id);
  assert.equal(reading.status, "unchecked");
  assert.match(reading.reason ?? "", reason);
  for (const key of ["actual", "unit", "matched", "source", "limitUsed"]) assert.ok(!Object.hasOwn(reading, key), key);
  assert.deepEqual(report.affected, []);
}

function forecast(time: string[], rain: (number | null)[]): Reply {
  return {
    routeId: weather.routeId,
    body: {
      ...(weather.body as object),
      daily_units: { time: "iso8601", rain_sum: "mm", showers_sum: "mm" },
      daily: { time, rain_sum: rain, showers_sum: time.map(() => 0) },
    },
  };
}

test("01 ambiguous Springfield asks for a region or country", async (t) => {
  const plan = example("researcher", "rain");
  assumption(plan, "rain").input.place = "Springfield";
  const { report, calls } = await verify(t, plan, [loadSample("place-ambiguous")], [pune.routeId]);
  unchecked(report, "rain", /region or country/);
  assert.equal(calls[0].query?.name, "Springfield");
});

test("02 mistyped place never reaches a substitute forecast", async (t) => {
  const plan = example("researcher", "rain");
  assumption(plan, "rain").input.place = "Punnezz";
  const { report, calls } = await verify(t, plan, [loadSample("place-missing")], [pune.routeId]);
  unchecked(report, "rain", /found no exact match/);
  assert.equal(calls[0].query?.name, "Punnezz");
});

test("03 seventeen days are rejected by checker validation before provider discovery", async (t) => {
  const plan = example("researcher", "rain");
  assumption(plan, "rain").input.days = "17";
  const { report } = await verify(t, plan, [], []);
  unchecked(report, "rain", /forecast days from 1 to 16/);
  assert.deepEqual(result(report, "rain").trace, []);
});

for (const { name, time, rain, complete } of [
  { name: "04 two dates cannot satisfy a three-day forecast", time: dates.slice(0, 2), rain: [1, 2], complete: false },
  { name: "05 three zero-rain and zero-shower dates hold", time: dates, rain: [0, 0, 0], complete: true },
  { name: "06 a null rainfall measurement is not zero", time: dates, rain: [0, null, 0], complete: false },
]) {
  test(name, async (t) => {
    const { report, calls } = await verify(t, example("researcher", "rain"), [pune, forecast(time, rain)],
      [pune.routeId, weather.routeId]);
    assert.deepEqual(calls.find(({ routeId }) => routeId === weather.routeId)?.query, {
      latitude: "18.51957", longitude: "73.85535", daily: "rain_sum,showers_sum", precipitation_unit: "mm",
      start_date: date, end_date: dates[2], timezone: "auto",
    });
    if (!complete) return unchecked(report, "rain", /complete daily rainfall forecast/);
    const reading = result(report, "rain");
    assert.equal(reading.status, "holds");
    assert.equal(reading.actual, 0);
    assert.equal(reading.unit, "mm");
    assert.equal(reading.source?.name, "Open-Meteo");
    assert.match(reading.matched ?? "", /Pune.*2026-12-30 to 2027-01-01, Asia\/Kolkata/);
    assert.deepEqual(report.affected, []);
  });
}

test("07 DOI URL and bare DOI yield identical report evidence and provider requests", async (t) => {
  const plan = example("researcher", "method");
  const bare = await verify(t, plan, [paper], [paper.routeId]);
  assumption(plan, "method").input.doi = "https://doi.org/10.1038/nature14539";
  const url = await submit(plan, [paper], [paper.routeId]);
  const reading = result(url.report, "method");
  assert.equal(reading.status, "holds");
  assert.equal(reading.actual, false);
  assert.equal(reading.source?.name, "OpenAlex");
  assert.match(reading.matched ?? "", /Deep learning.*2015/);
  assert.deepEqual(url.report.results, bare.report.results);
  assert.deepEqual(url.report.affected, []);
  assert.deepEqual(url.calls, bare.calls);
  assert.deepEqual(url.calls[0].query, (paper.request as Call).query);
});

test("08 metadata for a different DOI gives no verdict", async (t) => {
  const { report, calls } = await verify(t, example("researcher", "method"), [retracted], [paper.routeId]);
  unchecked(report, "method", /no paper with this DOI/);
  assert.deepEqual(calls[0].query, (paper.request as Call).query);
});

test("09 a lodash version range is rejected before provider discovery", async (t) => {
  const plan = example("developer", "lodash");
  assumption(plan, "lodash").input.version = "^4.17.21";
  const { report } = await verify(t, plan, [], []);
  unchecked(report, "lodash", /exact version/);
  assert.deepEqual(result(report, "lodash").trace, []);
});

test("10 an empty OSV response cannot certify a registry-confirmed missing version", async (t) => {
  const plan = example("developer", "lodash");
  const input = assumption(plan, "lodash").input;
  input.version = "999.0.0";
  const registryBody = structuredClone(missing.body) as { data: { metadata: { sourceURL: string; url: string } } };
  const url = "https://api.deps.dev/v3/systems/npm/packages/lodash/versions/999.0.0";
  Object.assign(registryBody.data.metadata, { sourceURL: url, url });
  const { report, calls } = await verify(t, plan, [clean, { ...missing, body: registryBody }],
    [clean.routeId, missing.routeId]);
  unchecked(report, "lodash", /no package lodash with version 999\.0\.0/);
  assert.deepEqual(calls.find(({ routeId }) => routeId === clean.routeId)?.body, {
    package: { ecosystem: "npm", name: "lodash" }, version: "999.0.0",
  });
  assert.deepEqual(calls.find(({ routeId }) => routeId === missing.routeId)?.body,
    { url, formats: ["rawHtml"], onlyMainContent: false });
});

function companyPage(kind: "similar" | "active"): Reply {
  const { data } = company.body as {
    data: { id: string; attributes: { registration: { status: string } } }[];
  };
  const record = structuredClone(data[kind === "active" ? 0 : 1]);
  if (kind === "active") record.attributes.registration.status = "LAPSED";
  return { ...company, body: { data: [record],
    meta: { pagination: { total: 1, currentPage: 1, perPage: 5, lastPage: 1 } } } };
}

for (const kind of ["similar", "active"] as const) {
  test(kind === "similar" ? "11 similar company names cannot stand in for Infosys"
    : "12 active company holds with separate lapsed LEI evidence", async (t) => {
    const fixture = companyPage(kind);
    const { report, calls } = await verify(t, example("small-business", "supplier"), [fixture], [company.routeId]);
    assert.equal(calls[0].query?.["filter[entity.legalName]"], "Infosys Limited");
    if (kind === "similar") return unchecked(report, "supplier", /no legal entity with this exact name/);
    const reading = result(report, "supplier");
    const id = (fixture.body as { data: { id: string }[] }).data[0].id;
    assert.equal(reading.status, "holds");
    assert.equal(reading.actual, "ACTIVE");
    assert.match(reading.matched ?? "", /Infosys Limited .*LAPSED/i);
    assert.ok(reading.matched?.includes(id));
    assert.equal(reading.source?.url, `https://api.gleif.org/api/v1/lei-records/${id}`);
    assert.deepEqual(report.affected, []);
  });
}

const places = [
  { ...pune, matches: (call: Call) => call.query?.name === "Pune" },
  { ...mumbai, matches: (call: Call) => call.query?.name === "Mumbai" },
];

test("13 same resolved endpoint holds at zero kilometres without routing", async (t) => {
  const plan = example("small-business", "delivery");
  const { input } = assumption(plan, "delivery");
  input.from = input.to;
  const { report } = await verify(t, plan, places, [pune.routeId]);
  const reading = result(report, "delivery");
  assert.equal(reading.status, "holds");
  assert.equal(reading.actual, 0);
  assert.equal(reading.unit, "km");
  assert.match(reading.matched ?? "", /Pune.*Pune.*same place/);
  assert.equal(reading.source?.name, "Open-Meteo Geocoding");
  assert.deepEqual(report.affected, []);
});

test("14 empty GraphHopper paths give no distance", async (t) => {
  const { report, calls } = await verify(t, example("small-business", "delivery"),
    [...places, { ...road, body: { paths: [] } }], [pune.routeId, mumbai.routeId, road.routeId]);
  unchecked(report, "delivery", /no driving route/);
  const request = calls.find(({ routeId }) => routeId === road.routeId);
  assert.deepEqual(request?.query?.point, ["19.07283,72.88261", "18.51957,73.85535"]);
  assert.equal(request?.query?.profile, "car");
});

test("15 today's 95.01 INR breaks the 95 limit and propagates through three parts", async (t) => {
  const plan = example("small-business");
  assumption(plan, "currency").limit.value = 95;
  const { report, calls } = await verify(t, plan,
    [...places, companyPage("active"), road, { ...rate, body: { date, base: "USD", quote: "INR", rate: 95.01 } }],
    [pune.routeId, mumbai.routeId, company.routeId, road.routeId, rate.routeId]);
  const reading = result(report, "currency");
  assert.equal(reading.status, "broken");
  assert.equal(reading.actual, 95.01);
  assert.equal(reading.unit, "INR");
  assert.equal(reading.limitUsed, 1); // The display ratio is rounded; the actual and verdict are precise.
  assert.equal(reading.matched, `1 USD in INR on ${date}`);
  assert.equal(reading.source?.name, "Frankfurter");
  assert.deepEqual(calls.find(({ routeId }) => routeId === rate.routeId)?.pathParams, { base: "USD", quote: "INR" });
  assert.equal(result(report, "supplier").status, "holds");
  assert.equal(result(report, "delivery").status, "at_risk");
  assert.deepEqual(report.affected, ["budget", "review", "visit"].map((partId) => ({ partId, because: ["currency"] })));
});
