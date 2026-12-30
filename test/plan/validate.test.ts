import assert from "node:assert/strict";
import { test } from "node:test";
import { validatePlan } from "../../src/plan/validate.ts";
import { samplePlan } from "../../src/samples/plan.ts";

const NOT_A_PLAN = "This is not a FactLock plan";

// Loose on purpose: these tests build broken plans.
type Loose = any;

const copy = (): Loose => structuredClone(samplePlan);

function problems(value: unknown): string[] {
  const found = validatePlan(value);
  assert.equal(found.ok, false, "expected the plan to be rejected");
  return found.ok ? [] : found.problems;
}

/** Changes the sample plan, then expects exactly one problem that matches. */
function rejects(change: (plan: Loose) => void, expected: RegExp) {
  const plan = copy();
  change(plan);
  const found = problems(plan);
  assert.equal(found.length, 1, found.join("\n"));
  assert.match(found[0]!, expected);
}

function accepts(change: (plan: Loose) => void) {
  const plan = copy();
  change(plan);
  const found = validatePlan(plan);
  assert.deepEqual(found.ok ? [] : found.problems, []);
}

const assumption = (id: string): Loose => ({ ...copy().assumptions[0], id });
const part = (id: string): Loose => ({ id, name: "Part", dependsOn: [] });
const many = <T>(count: number, make: (id: string) => T) => Array.from({ length: count }, (_, i) => make(`x${i}`));

test("the sample plan comes back equal, as a new object, and is not changed", () => {
  const input = copy();
  const found = validatePlan(input);
  assert.deepEqual(found, { ok: true, plan: samplePlan });
  assert.ok(found.ok && found.plan !== input && found.plan.assumptions[0] !== input.assumptions[0]);
  assert.notEqual(found.ok && found.plan.parts[0]!.dependsOn, input.parts[0].dependsOn);
  assert.deepEqual(input, samplePlan);
});

test("anything that is not a plan gives one problem", () => {
  const throwing = { get assumptions(): never { throw new Error("trap"); } };
  const values = [null, undefined, 1, "plan", true, [], [samplePlan], {}, { version: 1 }, throwing,
    { version: 1, assumptions: {}, parts: [] }, { version: 1, assumptions: [], parts: "none" }];
  for (const value of values) assert.deepEqual(problems(value), [NOT_A_PLAN]);
});

test("another version is refused", () => {
  for (const version of [2, 0, "1", undefined])
    assert.deepEqual(problems({ ...copy(), version }), ["This plan was made for another version of FactLock"]);
});

test("unknown keys are dropped and text is trimmed", () => {
  const plan = copy();
  plan.extra = 1;
  plan.name = "  Trip  ";
  plan.assumptions[0].statement = "  cheap dollar ";
  plan.assumptions[0].input.base = " USD ";
  plan.assumptions[0].limit.note = "x";
  plan.parts[0].name = " Budget\n";
  plan.parts[0].color = "red";
  const hostile = JSON.parse(JSON.stringify(plan).replace("{", '{"__proto__":{"polluted":true},'));
  const found = validatePlan(hostile);
  assert.ok(found.ok);
  assert.deepEqual(Object.keys(found.plan), ["version", "name", "assumptions", "parts"]);
  assert.equal(Object.getPrototypeOf(found.plan), Object.prototype);
  assert.equal(found.plan.name, "Trip");
  assert.equal(found.plan.assumptions[0]!.statement, "cheap dollar");
  assert.equal(found.plan.assumptions[0]!.input.base, "USD");
  assert.deepEqual(found.plan.assumptions[0]!.limit, { op: "<=", value: 86 });
  assert.deepEqual(found.plan.parts[0], { id: "budget", name: "Budget", dependsOn: ["dollar", "supplier"] });
});

test("the plan name has 1 to 100 characters", () => {
  accepts((p) => (p.name = `  ${"n".repeat(100)}  `));
  accepts((p) => (p.name = "n"));
  for (const name of ["", "   ", "n".repeat(101), 5, null, undefined])
    rejects((p) => (p.name = name), /plan needs a name/);
});

test("there are 1 to 10 assumptions and 0 to 10 parts", () => {
  accepts((p) => ((p.assumptions = many(1, assumption)), (p.parts = [])));
  accepts((p) => ((p.assumptions = many(10, assumption)), (p.parts = many(10, (id) => part(`p${id}`)))));
  rejects((p) => ((p.assumptions = []), (p.parts = [])), /at least one assumption/);
  rejects((p) => (p.assumptions = many(11, assumption)), /at most 10 assumptions/);
  rejects((p) => (p.parts = many(11, part)), /at most 10 parts/);
});

test("a list that is too long is not read", () => {
  const plan = copy();
  plan.assumptions = new Array(1_000_000);
  plan.parts = new Array(1_000_000);
  assert.deepEqual(problems(plan), ["A plan can have at most 10 assumptions", "A plan can have at most 10 parts"]);
});

test("items that are not objects, and holes in lists, are reported", () => {
  for (const item of [null, 3, "x", [], undefined]) {
    rejects((p) => (p.assumptions = [...p.assumptions, item]), /^Assumption 7: this is not an assumption$/);
    rejects((p) => (p.parts = [...p.parts, item]), /^Part 4: this is not a part/);
  }
  const plan = copy();
  plan.parts = new Array(1);
  assert.deepEqual(problems(plan), ["Part 1: this is not a part of a plan"]);
});

test("ids are short, plain and used once", () => {
  accepts((p) => (p.parts[2].id = "A-z_0".padEnd(40, "9")));
  for (const id of ["", "a".repeat(41), "a b", "é", "a.b", 7, null, undefined])
    rejects((p) => (p.parts[2].id = id), /its id must be/);
  rejects((p) => (p.parts[2].id = "analysis"), /"analysis" is used more than once/);
  rejects((p) => (p.parts[2].id = "dollar"), /used more than once/);
  rejects((p) => p.assumptions.push(assumption("lodash")), /used more than once/);
});

test("statements have 1 to 200 characters", () => {
  accepts((p) => (p.assumptions[0].statement = "s".repeat(200)));
  for (const statement of ["", "  ", "s".repeat(201), 4, undefined])
    rejects((p) => (p.assumptions[0].statement = statement), /^Assumption 1.*what you believe/);
});

test("the type must be a known one", () => {
  for (const type of ["constructor", "toString", "__proto__", "hasOwnProperty", "", "Weather", 1, null, undefined])
    rejects((p) => (p.assumptions[0].type = type), /kind of check is not known/);
});

test("input holds exactly the checker's fields", () => {
  accepts((p) => (p.assumptions[0].input.base = "u".repeat(200)));
  rejects((p) => delete p.assumptions[1].input.version, /^Assumption 2 \(".*"\): fill in "Version"$/);
  for (const base of ["", "  ", 5, null, ["USD"]])
    rejects((p) => (p.assumptions[0].input.base = base), /fill in "Price of 1"/);
  rejects((p) => (p.assumptions[0].input.base = "u".repeat(201)), /200 characters or shorter/);
  rejects((p) => (p.assumptions[0].input.more = "x"), /"more" is not used/);
  rejects((p) => (p.assumptions[0].input = JSON.parse('{"base":"USD","quote":"INR","__proto__":"x"}')),
    /"__proto__" is not used/);
  for (const input of [null, "USD", [], undefined])
    rejects((p) => (p.assumptions[0].input = input), /details to check are missing/);
  rejects((p) => (p.assumptions[0].input = Object.create({ base: "USD", quote: "INR" }, {
    quote: { value: "INR", enumerable: true },
  })), /fill in "Price of 1"/);
});

test("fields with options accept only those", () => {
  accepts((p) => (p.assumptions[1].input.ecosystem = " PyPI "));
  rejects((p) => (p.assumptions[1].input.ecosystem = "pip"), /must be one of npm, PyPI/);
});

test("options match in any letter case and come back spelled officially", () => {
  for (const [typed, official] of [["pypi", "PyPI"], ["NPM", "npm"], [" CRATES.IO ", "crates.io"]]) {
    const plan = copy();
    plan.assumptions[1].input.ecosystem = typed;
    const found = validatePlan(plan);
    assert.equal(found.ok && found.plan.assumptions[1]!.input.ecosystem, official);
    assert.equal(plan.assumptions[1].input.ecosystem, typed);
  }
});

test("number limits take a finite number, at most or at least", () => {
  accepts((p) => (p.assumptions[0].limit = { op: ">=", value: -5 }));
  accepts((p) => (p.assumptions[0].limit = { op: "<=", value: 0 }));
  const bad = [{ op: "=", value: 1 }, { op: "<", value: 1 }, { op: "<=", value: "86" }, { op: "<=", value: NaN },
    { op: "<=", value: Infinity }, { op: "<=" }, {}, null, [], "86"];
  for (const limit of bad) rejects((p) => (p.assumptions[0].limit = limit), /enter a number/);
});

test("fixed limits must be the checker's own", () => {
  const bad = [{ op: "=", value: true }, { op: "=", value: "false" }, { op: "<=", value: false }, {}, null];
  for (const limit of bad)
    rejects((p) => (p.assumptions[2].limit = limit), /condition must be "It has not been retracted"/);
  rejects((p) => (p.assumptions[1].limit.value = 1), /condition must be/);
});

test("part names have 1 to 100 characters", () => {
  accepts((p) => (p.parts[0].name = "n".repeat(100)));
  for (const name of ["", " ", "n".repeat(101), {}, undefined])
    rejects((p) => (p.parts[0].name = name), /^Part 1.*give it a name/);
});

test("links are at most 20 different ids of other things in the plan", () => {
  accepts((p) => (p.parts[0].dependsOn = []));
  accepts((p) => (p.parts[0].dependsOn = ["visit"]));
  accepts((p) => ((p.parts[0].dependsOn = ["analysis"]), (p.parts[1].dependsOn = ["budget"])));
  accepts((p) => {
    p.assumptions = many(10, assumption);
    p.parts = many(10, (id) => part(`p${id}`));
    p.parts[0].dependsOn = [...p.assumptions, ...p.parts.slice(1)].map((item: Loose) => item.id);
  });
  rejects((p) => (p.parts[0].dependsOn = many(21, (id) => id)), /at most 20 things/);
  rejects((p) => (p.parts[0].dependsOn = ["dollar", "dollar"]), /lists "dollar" twice/);
  rejects((p) => (p.parts[0].dependsOn = ["budget"]), /cannot depend on itself/);
  rejects((p) => (p.parts[0].dependsOn = ["nothing"]), /"nothing", which is not in this plan/);
  for (const link of [1, null, "", "a b", "x".repeat(41)])
    rejects((p) => (p.parts[0].dependsOn = [link]), /is not valid/);
  for (const links of [null, "dollar", {}, undefined])
    rejects((p) => (p.parts[0].dependsOn = links), /list of what it depends on/);
});

test("all problems are collected, up to 20", () => {
  const plan = copy();
  plan.name = "";
  plan.assumptions[0].statement = "";
  delete plan.assumptions[1].input.version;
  plan.parts[0].dependsOn = ["nothing"];
  assert.equal(problems(plan).length, 4);

  plan.assumptions = many(10, () => ({}));
  plan.parts = many(10, () => ({}));
  assert.equal(problems(plan).length, 20);
});

test("long quoted text is cut", () => {
  const plan = copy();
  plan.assumptions[0].statement = "word ".repeat(30);
  plan.assumptions[0].input = { ["k".repeat(5000)]: "x" };
  const found = problems(plan);
  assert.ok(found.length > 0);
  for (const problem of found) assert.ok(problem.length < 150, problem);
  assert.match(found[0]!, /^Assumption 1 \("(word ){8}…"\)/);
});

test("deeply odd shapes are reported, not thrown", () => {
  let deep: unknown = "end";
  for (let i = 0; i < 100_000; i++) deep = [deep];
  const loop: Loose = {};
  loop.self = loop;
  for (const odd of [deep, loop, Symbol("s"), 1n, () => 1]) {
    const plan: Loose = { version: 1, name: odd, assumptions: [odd], parts: [{ id: odd, name: odd, dependsOn: [odd] }] };
    assert.ok(problems(plan).length > 0);
  }
});
