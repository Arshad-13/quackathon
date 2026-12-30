import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { weather } from "../../src/checkers/weather.ts";
import { loadSample } from "../../src/samples/load.ts";
import { CheckProblem, type Tools } from "../../src/types.ts";

const sample = loadSample("weather");
const place = loadSample("place-pune");
const input = { place: "Pune, India", days: "3" };
const freeze = (t: TestContext, now = "2026-12-29T20:00:00Z") =>
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
const dates = (first: string, days: number) => Array.from({ length: days },
  (_, index) => new Date(Date.parse(first) + index * 86_400_000).toISOString().slice(0, 10));

function forecast(days = 3) {
  const body = sample.body as { latitude: number; longitude: number; timezone: string };
  return {
    latitude: body.latitude, longitude: body.longitude, timezone: body.timezone,
    daily_units: { time: "iso8601", rain_sum: "mm", showers_sum: "mm" },
    daily: {
      time: dates("2026-12-30", days),
      rain_sum: Array<number | null>(days).fill(0),
      showers_sum: Array<number | null>(days).fill(0),
    },
  };
}

function fake(body: unknown): Tools {
  return {
    async use(step) {
      if (step.accept(place.routeId)) return place.body;
      assert.ok(step.accept(sample.routeId));
      const [entry] = (place.body as { results: { latitude: number; longitude: number }[] }).results;
      assert.deepEqual(step.request.query, {
        latitude: String(entry.latitude), longitude: String(entry.longitude),
        daily: "rain_sum,showers_sum", precipitation_unit: "mm", start_date: step.request.query?.start_date,
        end_date: step.request.query?.end_date, timezone: "auto",
      });
      return body;
    },
  };
}

test("reads a zero forecast spanning local days at the minimum and maximum periods", async (t) => {
  freeze(t, "2026-12-30T06:00:00Z"); // UTC and India share the date, so 16 days are in reach.
  for (const days of [1, 3, 16]) {
    const result = await weather.read({ ...input, days: String(days) }, fake(forecast(days)));
    assert.equal(result.actual, 0);
    assert.equal(result.unit, "mm");
    assert.match(result.matched ?? "", /Pune, Maharashtra, India \(2026-12-30.*Asia\/Kolkata/);
  }
});

test("adds rain and showers across the complete forecast without rounding the total", async (t) => {
  freeze(t);
  const body = forecast();
  body.daily.rain_sum = [0.1, 0, 0.00001];
  body.daily.showers_sum = [0, 0.2, 0];
  assert.equal((await weather.read(input, fake(body))).actual, 0.30001);
});

test("rejects missing or inconsistent dates, series, units and timezone", async (t) => {
  freeze(t);
  const body = forecast();
  for (const invalid of [
    null, {}, sample.body, // The capture reports all precipitation, including possible snow.
    { ...body, timezone: "UTC" },
    { ...body, timezone: undefined },
    { ...body, daily_units: undefined },
    { ...body, daily_units: { ...body.daily_units, showers_sum: "inch" } },
    { ...body, daily: { ...body.daily, time: ["2026-12-29", "2026-12-30", "2026-12-31"] } },
    { ...body, daily: { ...body.daily, time: ["2026-12-30", "2026-12-31", "2026-12-32"] } },
    { ...body, daily: { ...body.daily, time: ["2026-12-30", "2027-01-01", "2027-01-02"] } },
    { ...body, daily: { ...body.daily, time: body.daily.time.slice(0, 2) } },
    ...[[0, null, 0], [0, "0", 0], [0, -1, 0], [0, Infinity, 0], [0, 0], [0, 0, 0, 0]].map(
      (rain_sum) => ({ ...body, daily: { ...body.daily, rain_sum } }),
    ),
  ]) await assert.rejects(weather.read(input, fake(invalid)), CheckProblem);
});

test("validates forecast period and requires a place", () => {
  for (const days of ["", "0", "17", "1.5", "1e1", "0x2", "Infinity"])
    assert.ok(weather.validate({ ...input, days }));
  assert.ok(weather.validate({ ...input, place: "" }));
  assert.equal(weather.validate({ ...input, days: " 16 " }), undefined);
});

/** Answers with the given place zone and records the forecast requests. */
function zoned(timezone: string, first: string, days: number) {
  const queries: unknown[] = [];
  const found = (place.body as { results: object[] }).results[0];
  const tools: Tools = {
    async use(step) {
      if (step.accept(place.routeId)) return { results: [{ ...found, timezone }] };
      const { start_date, end_date } = step.request.query ?? {};
      queries.push([start_date, end_date]);
      const body = forecast(days);
      return { ...body, timezone, daily: { ...body.daily, time: dates(first, days) } };
    },
  };
  return { tools, queries };
}

test("asks for the place's own dates when they differ from the UTC date", async (t) => {
  freeze(t, "2026-12-29T19:00:00Z"); // 00:30 on the 30th in India.
  const india = zoned("Asia/Kolkata", "2026-12-30", 3);
  assert.equal((await weather.read(input, india.tools)).actual, 0);
  assert.deepEqual(india.queries, [["2026-12-30", "2027-01-01"]]);

  t.mock.timers.setTime(Date.parse("2026-12-31T01:00:00Z")); // 20:00 on the 30th in New York.
  const newYork = zoned("America/New_York", "2026-12-30", 16);
  assert.equal((await weather.read({ ...input, days: "16" }, newYork.tools)).actual, 0);
  assert.deepEqual(newYork.queries, [["2026-12-30", "2027-01-14"]]);
});

test("refuses 16 days only when they are out of reach, without asking for the forecast", async (t) => {
  freeze(t, "2026-12-29T19:00:00Z");
  const far = zoned("Asia/Kolkata", "2026-12-30", 16);
  await assert.rejects(weather.read({ ...input, days: "16" }, far.tools), /doesn't reach that far yet. Try 15/);
  assert.deepEqual(far.queries, []);
  const near = zoned("Asia/Kolkata", "2026-12-30", 15);
  await weather.read({ ...input, days: "15" }, near.tools);
  assert.deepEqual(near.queries, [["2026-12-30", "2027-01-13"]]);
});

test("keeps the requested dates when local midnight passes during the request", async (t) => {
  freeze(t, "2026-12-30T18:29:00Z"); // 23:59 on the 30th in India.
  const { tools } = zoned("Asia/Kolkata", "2026-12-30", 3);
  const reading = await weather.read(input, {
    async use(step) {
      const body = await tools.use(step);
      if (!step.accept(place.routeId)) t.mock.timers.setTime(Date.parse("2026-12-30T18:31:00Z"));
      return body;
    },
  });
  assert.match(reading.matched ?? "", /2026-12-30 to 2027-01-01/);
});
