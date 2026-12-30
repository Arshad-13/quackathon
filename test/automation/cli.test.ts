import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, type TestContext } from "node:test";
import { runCli } from "../../src/cli.ts";
import { samplePlan } from "../../src/samples/plan.ts";
import { sampleReport } from "../../src/samples/report.ts";
import type { Plan, PlanReport, Status } from "../../src/types.ts";

const plan: Plan = { ...samplePlan, assumptions: samplePlan.assumptions.slice(0, 2), parts: [] };

async function fixture(t: TestContext, body: string | Uint8Array = JSON.stringify(plan)) {
  const directory = await mkdtemp(join(tmpdir(), "factlock-cli-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, "factlock.json");
  await writeFile(file, body);
  return file;
}

function engine(input: Plan, statuses: Status[]): PlanReport {
  return {
    plan: input, checkedAt: sampleReport.checkedAt, affected: [],
    results: input.assumptions.map(({ id }, index) => ({
      assumptionId: id, status: statuses[index], checkedAt: sampleReport.checkedAt,
      trace: [], ...(statuses[index] !== "unchecked" && { actual: 12 }),
    })),
  };
}

async function execute(args: string[], check: (plan: Plan) => Promise<PlanReport>) {
  const output: string[] = [];
  const warnings: string[] = [];
  const status = await runCli(args, { check, print: (text) => output.push(text), warn: (text) => warnings.push(text) });
  return { status, output, warnings };
}

test("validates the plan and prints each status and observation", async (t) => {
  const file = await fixture(t);
  const result = await execute(["check", file], async (input) => {
    assert.deepEqual(input, plan);
    return engine(input, ["holds", "at_risk"]);
  });
  assert.equal(result.status, 0);
  assert.match(result.output.join("\n"), /FactLock.*2026-12-30/);
  assert.match(result.output.join("\n"), /Holds: .*observed 12/);
  assert.match(result.output.join("\n"), /At risk: /);
  assert.deepEqual(result.warnings, []);
});

test("unchecked is a warning and a broken result still produces sanitised JSON with exit 1", async (t) => {
  const file = await fixture(t);
  const privateText = "PRIVATE PLAN DATA";
  for (const first of ["holds", "broken"] as const) {
    const result = await execute(["check", file, "--json"], async (input) => {
      const actual = engine(input, [first, "unchecked"]);
      Object.assign(actual.results[1], { reason: privateText, matched: privateText, trace: [{ diagnostic: privateText }] });
      return actual;
    });
    assert.equal(result.status, first === "broken" ? 1 : 0);
    assert.equal(result.output.length, 1);
    assert.deepEqual(JSON.parse(result.output[0]), { version: 1, checkedAt: sampleReport.checkedAt, results: [first, "unchecked"] });
    assert.match(result.warnings[0], /Warning: 1 assumption/);
    assert.ok(!JSON.stringify(result).includes(privateText));
  }
});

test("rejects invalid invocation, unreadable files, malformed JSON and invalid plans with exit 2", async (t) => {
  const files = [
    await fixture(t, ""),
    await fixture(t, "{"),
    await fixture(t, JSON.stringify({ ...plan, assumptions: [] })),
    await fixture(t, Uint8Array.of(0xff, 0xfe)),
  ];
  const unexpected = async () => assert.fail("Executed engine for invalid input");
  for (const argv of [
    [], ["status"], ["check", "--json"], ["check", files[0], "--unknown"],
    ["check", files[0] + ".missing"], ...files.map((file) => ["check", file]),
  ]) {
    const result = await execute(argv, unexpected);
    assert.equal(result.status, 2);
    assert.deepEqual(result.output, []);
    assert.ok(result.warnings.length);
  }
});

test("uses exit 3 and conceals exceptions and malformed engine results", async (t) => {
  const file = await fixture(t);
  for (const check of [
    async () => { throw new Error("provider details and token"); },
    async (input: Plan) => ({ ...engine(input, ["holds", "holds"]), checkedAt: "yesterday" }),
    async (input: Plan) => ({ ...engine(input, ["holds", "holds"]), results: [] }),
    async (input: Plan) => engine({ ...input, assumptions: [...input.assumptions].reverse() }, ["holds", "holds"]),
  ]) {
    const result = await execute(["check", file, "--json"], check);
    assert.deepEqual(result, { status: 3, output: [], warnings: ["FactLock couldn't finish the checks"] });
  }
});

test("runs the actual CLI entry point and keeps JSON stdout empty for invalid input", async (t) => {
  const file = await fixture(t, "{");
  const cli = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
  const result = spawnSync(process.execPath, [cli, "check", file, "--json"], { encoding: "utf8" });
  assert.ifError(result.error);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Invalid plan/);
});

test("says why a check has no answer, on one safe line", async (t) => {
  const file = await fixture(t);
  const result = await execute(["check", file], async (input) => {
    const actual = engine(input, ["holds", "unchecked"]);
    actual.results[1].reason = "The data source\nis having problems";
    return actual;
  });
  assert.equal(result.output[2],
    `- Couldn't check: ${input(1).statement} (The data source is having problems)`);
});

const input = (index: number) => plan.assumptions[index];

test("adds the unit and rounds only when the value stays on its side of the limit", async (t) => {
  for (const [op, value, actual, shown] of [
    ["<=", 150, 141.3549, "141.35"],
    ["<=", 150, 150.001, "150.001"],
    ["<=", 150, 149.999, "149.999"],
    [">=", 2, 1.996, "1.996"],
    ["<=", 1.005, 1.005, "1.005"],
    ["<=", 150, 150, "150"],
  ] as const) {
    const assumption = { ...input(0), limit: { op, value } };
    const file = await fixture(t, JSON.stringify({ ...plan, assumptions: [assumption] }));
    const result = await execute(["check", file], async (checked) => {
      const report = engine(checked, ["holds"]);
      Object.assign(report.results[0], { actual, unit: "km\u001b" });
      return report;
    });
    assert.ok(result.output[1].endsWith(`(observed ${shown} km , expected ${op} ${value})`), result.output[1]);
  }
});

test("lists affected parts by name with their causes, in the readable output only", async (t) => {
  const parts = [{ id: "budget", name: "Budget\u202e", dependsOn: plan.assumptions.map(({ id }) => id) }];
  const file = await fixture(t, JSON.stringify({ ...plan, parts }));
  const check = async (checked: Plan) => ({
    ...engine(checked, ["broken", "broken"]),
    affected: [{ partId: "budget", because: checked.assumptions.map(({ id }) => id) }],
  });
  const readable = await execute(["check", file], check);
  assert.deepEqual(readable.output.slice(3), [
    "Affected parts:",
    `- Budget : because of ${input(0).statement}; ${input(1).statement}`,
  ]);
  const machine = await execute(["check", file, "--json"], check);
  assert.equal(machine.output.length, 1);
  assert.deepEqual(Object.keys(JSON.parse(machine.output[0])), ["version", "checkedAt", "results"]);
});

test("says when the plan file is missing", async (t) => {
  const file = await fixture(t);
  const result = await execute(["check", file + ".missing"], async () => assert.fail("Executed engine"));
  assert.deepEqual(result, { status: 2, output: [], warnings: ["Couldn't find the plan file"] });
});
