import assert from "node:assert/strict";
import { test } from "node:test";
import { resolvePlace } from "../../src/checkers/place.ts";
import { loadSample } from "../../src/samples/load.ts";
import { CheckProblem, type Tools } from "../../src/types.ts";

const fake = (body: unknown): Tools => ({ use: async () => body });
const mumbai = loadSample("place-mumbai");
const pune = loadSample("place-pune");

test("resolves a unique place with latitude and longitude in named fields", async () => {
  const [entry] = (mumbai.body as { results: Record<string, unknown>[] }).results;
  const result = await resolvePlace(" mUMbai ", {
    async use(step) {
      assert.ok(step.accept(mumbai.routeId));
      assert.ok(!step.accept("open-meteo:get:/v1/forecast"));
      assert.equal(step.request.query?.name, "mUMbai");
      return mumbai.body;
    },
  });
  assert.deepEqual(result, {
    id: entry.id, latitude: entry.latitude, longitude: entry.longitude,
    label: "Mumbai, Maharashtra, India", timezone: "Asia/Kolkata",
  });
});

test("requires hints for ambiguous real results and accepts country codes and regions", async () => {
  const springfield = loadSample("place-ambiguous").body;
  await assert.rejects(resolvePlace("Springfield", fake(springfield)), /Several places match/);
  for (const hint of ["Illinois", "Illinois, USA"])
    assert.equal((await resolvePlace(`Springfield, ${hint}`, fake(springfield))).label,
      "Springfield, Illinois, United States");
  assert.equal((await resolvePlace("Pune", fake(pune.body))).label, "Pune, Maharashtra, India");
  assert.equal((await resolvePlace("Pune, Maharashtra, in", fake(pune.body))).label, "Pune, Maharashtra, India");
  await assert.rejects(resolvePlace("Pune, Japan", fake(pune.body)), /no exact match/);
});

test("rejects missing, fuzzy or malformed place results", async () => {
  for (const body of [loadSample("place-missing").body, { results: [] }, mumbai.body])
    await assert.rejects(resolvePlace("Unknown", fake(body)), /no exact match/);
  for (const body of [null, {}, [], { results: null }, { results: [null] }, { error: true, results: [] }])
    await assert.rejects(resolvePlace("Mumbai", fake(body)), CheckProblem);
});

test("rejects missing, nonnumeric, out-of-range and detectably swapped coordinates", async () => {
  for (const coordinates of [
    {}, { latitude: "19", longitude: 72 }, { latitude: 91, longitude: 72 },
    { latitude: 19, longitude: -181 }, { latitude: 120, longitude: 19 },
    { latitude: 19, longitude: Infinity },
  ]) await assert.rejects(resolvePlace("Mumbai", fake({
    results: [{ id: 1, name: "Mumbai", ...coordinates }],
  })), /valid coordinates/);
});

function town(id: number, population?: unknown, extra: Record<string, unknown> = {}) {
  return { id, name: "Town", latitude: id, longitude: id, ...(population !== undefined && { population }), ...extra };
}

/** Pads a result list to the 100 entries that Open-Meteo returns at most. */
function fullList(...entries: unknown[]) {
  const filler = { name: "Elsewhere" };
  return { results: [...entries, ...Array(100 - entries.length).fill(filler)] };
}

test("picks a city of 100,000 that is 10 times the next namesake, in short and full lists", async () => {
  for (const results of [
    [town(1, 100_000), town(2, 10_000)],
    [town(2, 10_000), town(1, 100_000)],
    [town(2), town(1, 100_000), town(3, 0)],
  ]) for (const body of [{ results }, fullList(...results)])
    assert.equal((await resolvePlace("Town", fake(body))).id, 1);
  assert.equal((await resolvePlace("Town", fake(fullList(town(1, 100_000))))).id, 1);
  assert.equal((await resolvePlace("Town", fake({ results: [town(1)] }))).id, 1);
});

test("stays ambiguous below either boundary, on a tie or without populations", async () => {
  for (const results of [
    [town(1, 99_999), town(2)],
    [town(1, 100_000), town(2, 10_001)],
    [town(1, 500_000), town(2, 500_000)],
    [town(1), town(2)],
  ]) for (const body of [{ results }, fullList(...results)])
    await assert.rejects(resolvePlace("Town", fake(body)), /Several places match/);
  for (const body of [fullList(town(1, 99_999)), fullList(town(1)), fullList()])
    await assert.rejects(resolvePlace("Town", fake(body)), /Add or change the region or country/);
});

test("refuses unreadable populations", async () => {
  for (const population of [null, "500000", -1, NaN, Infinity])
    await assert.rejects(resolvePlace("Town", fake({ results: [town(1, 500_000), town(2, population)] })),
      /couldn't read/);
});

test("reads UK and USA as country codes", async () => {
  const results = [town(1, 5, { country_code: "GB" }), town(2, 5, { country_code: "US" })];
  assert.equal((await resolvePlace("Town, UK", fake({ results }))).id, 1);
  assert.equal((await resolvePlace("Town, usa", fake({ results }))).id, 2);
});

test("refuses a lone small namesake beside a far bigger place under another name, unless hinted", async () => {
  const village = town(1, 500, { country_code: "US" });
  const city = { ...town(2, 12_000_000), name: "Mumbai" };
  for (const body of [{ results: [city, village] }, fullList(city, town(1, 100_000), { ...city, population: 1e6 })])
    await assert.rejects(resolvePlace("Town", fake(body)), /Several places match/);
  await assert.rejects(resolvePlace("Town", fake({ results: [town(1), { ...city, population: 100_000 }] })),
    /Several places match/);
  assert.equal((await resolvePlace("Town, US", fake({ results: [city, village] }))).id, 1);
  for (const population of [99_999, 4_999, null, "12000000", -1, Infinity])
    assert.equal((await resolvePlace("Town", fake({ results: [village, { ...city, population }] }))).id, 1);
  assert.equal((await resolvePlace("Town", fake({ results: [town(1, 10_001), { ...city, population: 100_000 }] }))).id, 1);
});

test("reads a two-letter hint as the country code or that US state only", async () => {
  const at = (id: number, population: number, country_code: string, admin1: string) =>
    town(id, population, { country_code, admin1 });
  const pick = (hint: string, ...results: unknown[]) => resolvePlace(`Town, ${hint}`, fake({ results }));
  const tennessee = at(1, 690_000, "US", "Tennessee");
  await assert.rejects(pick("IN", tennessee), /no exact match/);
  assert.equal((await pick("IN", tennessee, at(2, 700, "US", "Indiana"))).id, 2);
  assert.equal((await pick("in", at(1, 3_000_000, "IN", "Maharashtra"), at(2, 0, "TL", "Oecusse"))).id, 1);
  const california = at(2, 100_000, "US", "California");
  await assert.rejects(pick("CA", at(1, 120_000, "CA", "Ontario"), california), /Several places match/);
  assert.equal((await pick("CA", at(1, 422_324, "CA", "Ontario"), at(2, 10_060, "US", "California"))).id, 1);
  assert.equal((await pick("ca", at(1, 5, "US", "Ohio"), california)).id, 2);
});

test("matches accents typed as separate characters", async () => {
  const results = [{ ...town(1), name: "Montr\u00e9al", admin1: "Qu\u00e9bec" }];
  assert.equal((await resolvePlace("Montre\u0301al, Que\u0301bec", fake({ results }))).id, 1);
});
