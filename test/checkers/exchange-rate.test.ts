import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { exchangeRate } from "../../src/checkers/exchange-rate.ts";
import { RouterError } from "../../src/router.ts";
import { loadSample } from "../../src/samples/load.ts";
import { CheckProblem, type Step, type Tools } from "../../src/types.ts";

const main = loadSample("exchange-rate");
const backup = loadSample("exchange-rate-backup");
const input = { base: "USD", quote: "INR" };
const sampleDate = (main.body as { date: string }).date;

/** Pretends it is the day the sample was saved, so that its rate stays recent. */
const onSampleDay = (t: TestContext) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(sampleDate) });

function fake(answer: unknown) {
  const steps: Step[] = [];
  const tools: Tools = {
    async use(step) {
      steps.push(step);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { steps, tools };
}

test("reads the rate from either route", async (t) => {
  onSampleDay(t);
  const { rate, date } = main.body as { rate: number; date: string };
  assert.deepEqual(await exchangeRate.read(input, fake(main.body).tools), {
    actual: rate,
    unit: "INR",
    source: { name: "Frankfurter", url: "https://frankfurter.dev" },
    matched: `1 USD in INR on ${date}`,
  });
  const [entry] = backup.body as { rate: number }[];
  assert.equal((await exchangeRate.read(input, fake(backup.body).tools)).actual, entry.rate);
});

test("sends the saved requests, with cleaned codes, and accepts only its routes", async (t) => {
  onSampleDay(t);
  const { steps, tools } = fake(main.body);
  await exchangeRate.read({ base: " usd ", quote: "inr " }, tools);
  const [step] = steps;
  assert.equal(steps.length, 1);
  assert.deepEqual(step.request.pathParams, (main.request as Step["request"]).pathParams);
  assert.deepEqual(step.request.query, (backup.request as Step["request"]).query);
  assert.deepEqual(step.backupRouteIds, [main.routeId, backup.routeId]);
  assert.ok(step.accept(main.routeId));
  assert.ok(step.accept(backup.routeId));
  assert.ok(!step.accept("frankfurter:get:/currencies"));
});

test("refuses empty and badly formed answers", async (t) => {
  onSampleDay(t);
  const good = { base: "USD", quote: "INR", rate: 90, date: sampleDate };
  const answers = [
    null,
    "90",
    {},
    [],
    [null, "x"],
    { ...good, rate: "90" },
    { ...good, rate: 0 },
    { ...good, rate: -1 },
    { ...good, rate: Infinity },
    { ...good, quote: "EUR" },
    [{ ...good, base: "GBP" }],
  ];
  for (const answer of answers)
    await assert.rejects(exchangeRate.read(input, fake(answer).tools), CheckProblem, JSON.stringify(answer));
});

test("refuses a rate that is old or has no date", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-30T23:00:00Z") });
  const entry = { base: "USD", quote: "INR", rate: 90 };
  for (const date of [undefined, null, 20261230, "yesterday", "2026-12-30T00:00:00Z", "2026-13-01", "2026-12-19"])
    await assert.rejects(
      exchangeRate.read(input, fake({ ...entry, date }).tools),
      { name: "CheckProblem", message: "Frankfurter has no recent rate for USD to INR" },
      String(date),
    );
  assert.equal((await exchangeRate.read(input, fake({ ...entry, date: "2026-12-20" }).tools)).actual, 90);
});

test("an unknown currency is explained, and other errors pass through", async () => {
  for (const kind of ["bad_request", "not_found"] as const) {
    const tools = fake(new RouterError(kind, "x", "no")).tools;
    await assert.rejects(exchangeRate.read({ base: "USD", quote: "ZZZ" }, tools), {
      name: "CheckProblem",
      message: "Frankfurter has no rate for USD to ZZZ",
    });
  }
  const error = new RouterError("upstream", "x", "down");
  await assert.rejects(exchangeRate.read(input, fake(error).tools), (caught) => caught === error);
});

test("validate explains wrong input", () => {
  const codes = "Enter both currencies as three-letter codes, such as USD and INR";
  assert.equal(exchangeRate.validate({ base: " usd", quote: "inr " }), undefined);
  assert.equal(exchangeRate.validate({}), codes);
  assert.equal(exchangeRate.validate({ base: "US", quote: "INR" }), codes);
  assert.equal(exchangeRate.validate({ base: "USD", quote: "rupees" }), codes);
  assert.equal(exchangeRate.validate({ base: "USD", quote: "usd" }), "Choose two different currencies");
});
