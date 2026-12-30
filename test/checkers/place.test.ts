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
  await assert.rejects(resolvePlace("Pune", fake(pune.body)), /ambiguous/);
  await assert.rejects(resolvePlace("Springfield", fake(loadSample("place-ambiguous").body)), /ambiguous/);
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
