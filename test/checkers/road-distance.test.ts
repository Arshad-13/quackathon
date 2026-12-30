import assert from "node:assert/strict";
import { test } from "node:test";
import { roadDistance } from "../../src/checkers/road-distance.ts";
import { judge } from "../../src/engine/judge.ts";
import { RouterError } from "../../src/router.ts";
import { loadSample } from "../../src/samples/load.ts";
import { CheckProblem, type Step, type Tools } from "../../src/types.ts";

const route = loadSample("road-distance");
const mumbai = loadSample("place-mumbai");
const pune = loadSample("place-pune");
const missing = loadSample("place-missing");
const springfield = loadSample("place-ambiguous");
const input = { from: "Mumbai", to: "Pune, India" };

function fake(body = route.body) {
  const steps: Step[] = [];
  const tools: Tools = {
    async use(step) {
      steps.push(step);
      if (step.accept(mumbai.routeId)) {
        const name = String(step.request.query?.name).toLowerCase();
        return ({ mumbai, pune, springfield }[name] ?? missing).body;
      }
      assert.ok(step.accept(route.routeId));
      if (body instanceof Error) throw body;
      return body;
    },
  };
  return { tools, steps };
}

test("uses GraphHopper's driving profile, latitude-first points and unrounded kilometre distance", async () => {
  const { tools, steps } = fake();
  const reading = await roadDistance.read(input, tools);
  const [path] = (route.body as { paths: { distance: number }[] }).paths;
  const point = [mumbai, pune].map((sample) => {
    const [entry] = (sample.body as { results: { latitude: number; longitude: number }[] }).results;
    return `${entry.latitude},${entry.longitude}`;
  });
  const savedQuery = (route.request as Step["request"]).query;
  assert.deepEqual(steps[2].request.query, { ...savedQuery, point });
  assert.equal(reading.actual, path.distance / 1000);
  assert.equal(reading.unit, "km");
  assert.equal(reading.matched, "Mumbai, Maharashtra, India → Pune, Maharashtra, India");
  assert.equal(judge({ op: "<=", value: 141.67469 }, reading.actual).status, "broken");
  assert.equal(judge({ op: "<=", value: 141.674698 }, reading.actual).status, "at_risk");
});

test("identical resolved places are zero and use no routing call", async () => {
  for (const [to, lookups] of [[" mUMbai ", 1], ["Mumbai, India", 2]] as const) {
    const { tools, steps } = fake();
    const reading = await roadDistance.read({ from: "Mumbai", to }, tools);
    assert.equal(reading.actual, 0);
    assert.match(reading.matched ?? "", /same place/);
    assert.equal(steps.length, lookups);
  }
});

test("unresolved or ambiguous endpoints never reach routing", async () => {
  for (const endpoints of [{ ...input, from: "Unknown" }, { ...input, to: "Unknown" }, { ...input, to: "Springfield" }]) {
    const { tools, steps } = fake();
    await assert.rejects(roadDistance.read(endpoints, tools), CheckProblem);
    assert.ok(steps.every((step) => step.accept(mumbai.routeId)));
  }
});

test("refuses unavailable and malformed routes and propagates request failures", async () => {
  const error = new RouterError("upstream", route.routeId, "provider details");
  await assert.rejects(roadDistance.read(input, fake(error).tools), (caught) => caught === error);
  for (const body of [
    null, {}, { message: "Connection not found", paths: [] }, { paths: [] },
    ...[null, {}, { distance: -1 }, { distance: 0 }, { distance: Infinity }, { distance: "40000" }]
      .map((path) => ({ paths: [path] })),
  ]) await assert.rejects(roadDistance.read(input, fake(body).tools), CheckProblem);
});

test("uses the primary route when several routes are present", async () => {
  const { tools } = fake({ paths: [{ distance: 170_000 }, { distance: 100_000 }] });
  assert.equal((await roadDistance.read(input, tools)).actual, 170);
});
