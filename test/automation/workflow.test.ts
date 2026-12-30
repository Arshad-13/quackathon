import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const workflow = (await readFile(new URL(".github/workflows/factlock.yml", root), "utf8")).replace(/\r\n/g, "\n");
const steps = workflow.split(/\n {6}- /).slice(1);
const step = (name: string) => steps.find((text) => text.startsWith(`name: ${name}\n`)) ?? "";

test("never runs for pull requests and needs only the main ref", () => {
  assert.doesNotMatch(workflow, /pull_request/);
  assert.match(workflow, /if: github\.ref == 'refs\/heads\/main'\n/);
  assert.doesNotMatch(workflow, /default_branch/);
});

test("keeps the key in one step and the token in the save step", () => {
  assert.equal(workflow.match(/secrets\./g)?.length, 1);
  assert.match(step("Check the monitored plan"), /PRODUCK_API_KEY: \$\{\{ secrets\.PRODUCK_API_KEY \}\}/);
  assert.equal(workflow.match(/github\.token/g)?.length, 1);
  assert.match(step("Save the latest report"), /github\.token/);
});

test("installs nothing, because the command needs only our files and node: modules", async () => {
  assert.doesNotMatch(workflow, /^ *(- )?(run: )?(npm|npx|pnpm|yarn) /m);
  const files = [new URL("src/cli.ts", root)];
  // for...of also visits what is pushed while it runs.
  for (const file of files) {
    const source = await readFile(file, "utf8");
    // Static imports and re-exports, bare imports and import() calls.
    const imports = /(?:^(?:import|export)\b[^;"]*?\bfrom\s*|^import\s*|\bimport\s*\(\s*)"([^"]+)"/gm;
    for (const [, name] of source.matchAll(imports)) {
      if (name.startsWith("node:")) continue;
      assert.match(name, /^\.{1,2}\//, `${name} in ${file.pathname}`);
      const next = new URL(name, file);
      if (!files.some(({ href }) => href === next.href)) files.push(next);
    }
  }
});

test("ends quietly, saving nothing, when there is no plan yet", () => {
  assert.match(step("Check the monitored plan"), /! -e factlock\.json.*\n.*::notice::.*\n +exit 0\n/);
  assert.match(step("Save the latest report"), /if: steps\.verify\.outputs\.status != ''\n/);
});

test("saves a failed report for a failed check, then fails the job", () => {
  const check = step("Check the monitored plan");
  assert.match(check, /\{"version":1,"checkedAt":"%s","failed":true\}/);
  assert.match(check, /\+%Y-%m-%dT%H:%M:%S\.000Z/);
  assert.match(step("Fail for a failed check"), /status == 'failed'[\s\S]*exit 1/);
  assert.ok(workflow.indexOf("name: Save the latest report") < workflow.indexOf("name: Fail for a failed check"));
});
