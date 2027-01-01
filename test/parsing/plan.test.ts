import assert from "node:assert/strict";
import { test } from "node:test";
import { runPlan } from "../../src/engine/index.ts";
import type { RunOptions } from "../../src/engine/run.ts";
import { readExtraction } from "../../src/parsing/extraction.ts";
import { createParseHandler, parseStatus } from "../../src/parsing/handler.ts";
import { configuredInference } from "../../src/parsing/inference.ts";
import { findAffected } from "../../src/plan/ripple.ts";
import { loadSample } from "../../src/samples/load.ts";

const name = "Field research";
const origin = "https://app.example";
const cap = { op: "<=", value: 10 };

function suggestion(id: string, type: string, source: string, input: object, limit: object) {
  return { id, type, source, statement: source, input, limit };
}

function extraction(assumptions: object[], parts: object[] = [], questions: string[] = []) {
  return { name, assumptions, parts, questions };
}

const budgetSource = "Equipment costs USD 1,500 with a maximum budget of INR 1,40,000.";
const equipment = {
  id: "currency", type: "exchange_rate", source: budgetSource,
  input: { base: "USD", quote: "INR" },
  budget: { cost: "1,500", cap: "1,40,000", costCurrency: "USD", capCurrency: "INR" },
};
const rain = suggestion("rain", "weather", "Pune can get at most 10 mm of rain over three days.",
  { place: "Pune", days: "3" }, cap);
const finish = [{ id: "budget", name: "Equipment budget", dependsOn: ["currency"] },
  { id: "visit", name: "Field visit", dependsOn: ["budget", "rain"] }];

test("validates all six types extracted from the same paragraph and keeps dependency chains", () => {
  const items = [
    equipment,
    rain,
    suggestion("drive", "road_distance", "Mumbai to Pune must be within 180 km by road.",
      { from: "Mumbai", to: "Pune" }, { op: "<=", value: 180 }),
    suggestion("paper", "paper_status", "Our method depends on DOI 10.1038/nature14539.",
      { doi: "10.1038/nature14539" }, { op: "=", value: false }),
    suggestion("company", "company_status", "Our supplier Infosys Limited must be active.",
      { name: "Infosys Limited" }, { op: "=", value: "ACTIVE" }),
    suggestion("software", "package_security", "npm lodash 4.17.21 must have zero known vulnerabilities.",
      { ecosystem: "npm", name: "lodash", version: "4.17.21" }, { op: "<=", value: 0 }),
  ];
  const prose = items.map(({ source }) => source).join(" ");
  const { plan, questions } = readExtraction(extraction(items, finish), prose);
  assert.ok(plan);
  assert.deepEqual(plan.assumptions.map(({ type }) => type), items.map(({ type }) => type));
  assert.deepEqual(plan.assumptions[0].limit, { op: "<=", value: 93.3333 });
  assert.deepEqual(plan.parts, finish);
  assert.deepEqual(questions, []);
});

test("computes budget limits from Indian and international grouping and decimal cents", () => {
  for (const raw of ["1,40,000.50", "140,000.50", "140000.50"]) {
    const source = `The equipment costs USD 1,500.25 against a maximum of INR ${raw}.`;
    const item = { ...equipment, source, budget: { ...equipment.budget, cap: raw, cost: "1,500.25" } };
    assert.deepEqual(readExtraction(extraction([item]), source).plan?.assumptions[0].limit,
      { op: "<=", value: 93.3181 });
  }
  for (const raw of ["14,00,00", "0", "140000.555", "9,999,999,999,999,999"]) {
    const source = `USD 1,500 costs at most INR ${raw}.`;
    assert.equal(readExtraction(extraction([
      { ...equipment, source, budget: { ...equipment.budget, cap: raw } },
    ]), source).plan, null);
  }
  assert.equal(readExtraction(extraction([{ ...equipment, budget: { ...equipment.budget, cap: "150,000" } }]),
    budgetSource).plan, null);
});

test("rounds budget limits down to six significant digits without loosening the budget", () => {
  for (const [cost, limit, expected] of [
    ["1,500", "140,000", 93.3333], ["1,500", "135,000", 90], ["3", "100", 33.3333],
    ["150", "1", 0.00666666], ["100", "9333", 93.33], ["0.07", "0.49", 7], ["3", "10,000,000", 3333330],
  ] as const) {
    const source = `It costs USD ${cost} with a maximum of INR ${limit}.`;
    const item = { ...equipment, source, budget: { ...equipment.budget, cost, cap: limit } };
    const value = readExtraction(extraction([item]), source).plan?.assumptions[0].limit.value;
    assert.equal(value, expected);
    // Compared in whole cents, because 0.49 / 0.07 is just under 7 in floating point.
    const cents = (amount: string) => Math.round(Number(amount.replaceAll(",", "")) * 100);
    assert.ok(Number(value) * cents(cost) <= cents(limit));
  }
});

test("tells the page only whether extraction is configured", async () => {
  for (const [infer, enabled] of [[undefined, false], [async () => ({}), true]] as const) {
    const response = parseStatus(infer);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { enabled });
  }
});

test("keeps clarification questions and omits incomplete, strict, and unsupported conditions", () => {
  const strict = { ...rain, source: "Rain in Pune must remain below 10 mm over three days." };
  const ambiguous = "We need a supplier named Acme and no traffic delays.";
  const incomplete = { ...rain, id: "incomplete", source: "Rain in Pune this week.", limit: undefined };
  const prose = [budgetSource, strict.source, ambiguous, incomplete.source].join(" ");
  const reply = extraction([equipment, strict, incomplete], finish, [
    "What is Acme’s exact legal name?", "FactLock cannot check traffic delays.",
  ]);
  const { plan, questions } = readExtraction(reply, prose);
  assert.deepEqual(plan?.assumptions.map(({ id }) => id), ["currency"]);
  assert.deepEqual(plan?.parts[1].dependsOn, ["budget"]);
  assert.match(questions.join(" "), /exact legal name.*traffic delays.*inclusive limit.*enter a number/);
  assert.equal(readExtraction(extraction([], [], ["Which Springfield?"]), "We will visit Springfield.").plan, null);
});

test("keeps both named branches of a plan when one branch has only unsupported requirements", () => {
  const prose = `${budgetSource} Staffing needs two certified operators. The opening depends on Procurement and Staffing. Procurement depends on the equipment budget.`;
  const parts = [
    { id: "procurement", name: "Procurement", dependsOn: ["currency"] },
    { id: "staffing", name: "Staffing", dependsOn: [] },
    { id: "opening", name: "Opening", dependsOn: ["procurement", "staffing"] },
  ];
  const warning = "FactLock cannot verify that two certified operators are available.";
  const { plan, questions } = readExtraction(extraction([equipment], parts, [warning]), prose);
  assert.ok(plan);
  assert.deepEqual(plan.parts, parts);
  assert.deepEqual(plan.assumptions.map(({ id }) => id), ["currency"]);
  assert.deepEqual(questions, [warning]);
  assert.deepEqual(findAffected(plan, [{
    assumptionId: "currency", status: "broken", checkedAt: "2026-12-30T12:00:00Z", trace: [],
  }]), [
    { partId: "procurement", because: ["currency"] },
    { partId: "opening", because: ["currency"] },
  ]);

  const unsupportedLink = { ...parts[1], dependsOn: ["certified-operators"] };
  assert.throws(() => readExtraction(extraction([equipment], [parts[0], unsupportedLink, parts[2]], [warning]), prose),
    /Invalid plan extraction/);
});

test("accepts an inclusive lower bound and delegates semantic input checking", () => {
  const source = "Pune must get no less than 10 mm of rain over three days.";
  const item = { ...rain, source, limit: { op: ">=", value: 10 } };
  assert.deepEqual(readExtraction(extraction([item]), source).plan?.assumptions[0].limit, item.limit);
  const invalid = readExtraction(extraction([{ ...item, input: { place: "Pune", days: "17" } }]), source);
  assert.equal(invalid.plan, null);
  assert.match(invalid.questions[0], /1 to 16/);
  const inclusive = "Rainfall in Pune must be less than or equal to 10 mm over three days.";
  assert.deepEqual(readExtraction(extraction([{ ...rain, source: inclusive }]), inclusive)
    .plan?.assumptions[0].limit, cap);
});

test("converts source-backed miles and inches and ignores nullable budget fields on direct rates", () => {
  const wet = "Pune can get at most 0.5 inches of rain over three days.";
  const drive = "Mumbai to Pune can be at most 100 miles by road.";
  const fx = "USD/INR must be at most 90.";
  const items = [
    { ...rain, source: wet, unit: "in", limit: { op: "<=", value: 0.5 } },
    { ...suggestion("drive", "road_distance", drive, { from: "Mumbai", to: "Pune" },
      { op: "<=", value: 100 }), unit: "mi" },
    { ...suggestion("rate", "exchange_rate", fx, { base: "USD", quote: "INR" },
      { op: "<=", value: 90 }), budget: null },
  ];
  const prose = [wet, drive, fx].join(" ");
  const result = readExtraction(extraction(items), prose);
  assert.deepEqual(result.plan?.assumptions.map(({ limit }) => limit.value), [12.7, 160.9344, 90]);
  const unmatched = readExtraction(extraction([{ ...items[0], limit: { op: "<=", value: 3 } }]), prose);
  assert.equal(unmatched.plan, null);
  assert.match(unmatched.questions[0], /exact threshold and its unit/);
});

test("flags contradictory bounds without dropping unrelated checks or leaving dangling edges", () => {
  const wet = "Pune needs at least 20 mm of rain over three days.";
  const paper = "DOI 10.1038/nature14539 must not be retracted.";
  const items = [
    rain,
    { ...rain, id: "minimum", source: wet, unit: "mm", limit: { op: ">=", value: 20 } },
    suggestion("paper", "paper_status", paper, { doi: "10.1038/nature14539" }, { op: "=", value: false }),
  ];
  const result = readExtraction(extraction(items, [
    { id: "review", name: "Review", dependsOn: ["rain", "minimum", "paper"] },
  ]), [rain.source, wet, paper].join(" "));
  assert.deepEqual(result.plan?.assumptions.map(({ id }) => id), ["paper"]);
  assert.deepEqual(result.plan?.parts[0].dependsOn, ["paper"]);
  assert.match(result.questions[0], /limits conflict/);
});

test("uses schema-constrained output for supported Groq models", async () => {
  const infer = configuredInference({
    FACTLOCK_LLM_URL: "https://api.groq.com/openai/v1/chat/completions", FACTLOCK_LLM_MODEL: "openai/gpt-oss-120b",
  }, async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.response_format.type, "json_schema");
    assert.equal(body.response_format.json_schema.strict, true);
    const { assumptions } = body.response_format.json_schema.schema.properties;
    assert.equal(assumptions.items.anyOf.length, 6);
    assert.equal(body.reasoning_format, "hidden");
    assert.equal(body.temperature, 0);
    return Response.json({ choices: [{ message: { content: JSON.stringify(extraction([])) } }] });
  });
  assert.ok(infer);
  assert.deepEqual(await infer("Plans", AbortSignal.timeout(1000)), extraction([]));
});

test("rejects malformed roots, fabricated quotes, unsupported checker types, and invalid dependency IDs", () => {
  for (const answer of [
    "not a JSON object", {}, extraction([{ ...rain, source: "Invented prose" }]),
    extraction([{ ...rain, type: "constructor" }]), extraction([rain, rain]),
    extraction([rain], [{ id: "visit", name: "Visit", dependsOn: ["unknown"] }]),
  ]) assert.throws(() => readExtraction(answer, rain.source));
});

function request(text: string, site = origin) {
  return new Request(origin + "/api/parse-plan", {
    method: "POST", headers: { origin: site, "content-type": "application/json" },
    body: JSON.stringify({ text }),
  });
}

test("configured inference sends structured chat and the parsed plan runs through the real engine", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-30T12:00:00Z") });
  const prose = budgetSource + " " + rain.source;
  const llm = configuredInference({
    FACTLOCK_LLM_URL: "https://llm.example/v1/chat/completions",
    FACTLOCK_LLM_MODEL: "test-model", FACTLOCK_LLM_API_KEY: "test-only",
  }, async (url, init) => {
    assert.equal(String(url), "https://llm.example/v1/chat/completions");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-only");
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body.response_format, { type: "json_object" });
    assert.equal(body.model, "test-model");
    assert.deepEqual(body.messages[1], { role: "user", content: prose });
    assert.equal(init?.redirect, "error");
    assert.ok(init?.signal);
    return Response.json({ choices: [{ message: { content: JSON.stringify(extraction([equipment, rain], finish)) } }] });
  });
  const handler = createParseHandler(llm, { FACTLOCK_ORIGINS: origin });
  const response = await handler(request(prose));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const { plan, questions } = await response.json();
  assert.deepEqual(questions, []);
  const samples = [loadSample("exchange-rate"), loadSample("place-pune"), loadSample("weather")];
  const router: RunOptions["router"] = {
    findRoutes: async () => [],
    async call<T>({ routeId }: Parameters<RunOptions["router"]["call"]>[0]) {
      const sample = samples.find((item) => item.routeId === routeId);
      assert.ok(sample);
      const body = routeId.startsWith("frankfurter") ? { ...sample.body as object, rate: 95 }
        : routeId === samples[2].routeId ? { ...sample.body as object,
          daily_units: { time: "iso8601", rain_sum: "mm", showers_sum: "mm" },
          daily: { time: ["2026-12-30", "2026-12-31", "2027-01-01"], rain_sum: [0, 0, 0], showers_sum: [0, 0, 0] },
        } : sample.body;
      return { routeId, status: 200, body: body as T, truncated: false, attempts: 1 };
    },
  };
  const report = await runPlan(plan, router);
  assert.deepEqual(report.results.map(({ status }) => status), ["broken", "holds"]);
  assert.deepEqual(report.affected, finish.map(({ id }) => ({ partId: id, because: ["currency"] })));
});

test("gracefully handles missing configuration, malformed requests and provider failures", async () => {
  const env = { FACTLOCK_ORIGINS: origin };
  assert.equal(configuredInference({}), undefined);
  assert.equal((await createParseHandler(undefined, env)(request("text"))).status, 503);
  const handler = createParseHandler(async () => { throw new Error("private response"); }, env);
  assert.equal((await handler(request("text", "https://elsewhere.example"))).status, 403);
  assert.equal((await handler(request(" "))).status, 400);
  assert.equal((await handler(request("x".repeat(4001)))).status, 400);
  const failed = await handler(request("text"));
  assert.equal(failed.status, 502);
  assert.doesNotMatch(await failed.text(), /private response/);
  const malformed = createParseHandler(async () => ({ choices: [] }), env);
  assert.equal((await malformed(request("text"))).status, 502);
  const decoder = configuredInference({ FACTLOCK_LLM_URL: "https://llm.example", FACTLOCK_LLM_MODEL: "test" },
    async () => Response.json({ choices: [{ message: { content: "{malformed" } }] }));
  assert.equal((await createParseHandler(decoder, env)(request("text"))).status, 502);

  const throttled = configuredInference({ FACTLOCK_LLM_URL: "https://llm.example", FACTLOCK_LLM_MODEL: "test" },
    async () => new Response("private quota response", { status: 429, headers: { "Retry-After": "23" } }));
  const limited = await createParseHandler(throttled, env)(request("text"));
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "23");
  assert.doesNotMatch(await limited.text(), /private quota response/);
});
