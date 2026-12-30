import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { weather } from "../../src/checkers/weather.ts";
import { loadSample } from "../../src/samples/load.ts";
import { CheckProblem, type Tools } from "../../src/types.ts";

const sample = loadSample("weather");
const place = loadSample("place-pune");
const input = { place: "Pune, India", days: "3" };
const today = Date.parse("2026-12-30T00:00:00Z");
const freeze = (t: TestContext) =>
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T20:00:00Z") });

function forecast(days = 3) {
  const body = sample.body as { latitude: number; longitude: number; timezone: string };
  return {
    latitude: body.latitude, longitude: body.longitude, timezone: body.timezone,
    daily_units: { time: "iso8601", rain_sum: "mm", showers_sum: "mm" },
    daily: {
      time: Array.from({ length: days }, (_, index) => new Date(today + index * 86_400_000).toISOString().slice(0, 10)),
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
        daily: "rain_sum,showers_sum", precipitation_unit: "mm", forecast_days: step.request.query?.forecast_days,
        timezone: "auto",
      });
      return body;
    },
  };
}

test("reads a zero forecast spanning local days at the minimum and maximum periods", async (t) => {
  freeze(t);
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
