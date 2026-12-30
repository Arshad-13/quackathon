import assert from "node:assert/strict";
import { test } from "node:test";
import { readPlanFile, writePlanFile } from "../../src/plan/file.ts";
import { samplePlan } from "../../src/samples/plan.ts";

const good = { ok: true, plan: samplePlan };
const bad = (message: string) => ({ ok: false, problems: [message] });
const DAMAGED = "This is not a FactLock file, or it is damaged";

test("writing gives 2-space JSON with a final newline, and reads back the same", () => {
  const before = structuredClone(samplePlan);
  const text = writePlanFile(samplePlan);
  assert.ok(text.startsWith('{\n  "version": 1,'));
  assert.ok(text.endsWith("}\n"));
  assert.deepEqual(readPlanFile(text), good);
  assert.deepEqual(samplePlan, before);
});

test("a leading byte order mark is accepted", () => {
  assert.deepEqual(readPlanFile(`\uFEFF${writePlanFile(samplePlan)}`), good);
});

test("an empty file is named as such", () => {
  for (const text of ["", "   ", " \n\t\r\n", "\uFEFF"])
    assert.deepEqual(readPlanFile(text), bad("This file is empty"));
});

test("files over 100,000 characters are refused", () => {
  const text = writePlanFile(samplePlan);
  assert.deepEqual(readPlanFile(text.padEnd(100_000)), good);
  assert.deepEqual(readPlanFile(text.padEnd(100_001)), bad("This file is too large to be a FactLock plan"));
});

test("invalid JSON is called damaged", () => {
  for (const text of ["hello", "{", "{'a':1}", writePlanFile(samplePlan).slice(0, 50)])
    assert.deepEqual(readPlanFile(text), bad(DAMAGED));
});

test("valid JSON is then checked as a plan", () => {
  for (const text of ["null", "3", "[]", "{}", '"x"', "[".repeat(50_000) + "]".repeat(50_000)])
    assert.deepEqual(readPlanFile(text), bad("This is not a FactLock plan"));
});
