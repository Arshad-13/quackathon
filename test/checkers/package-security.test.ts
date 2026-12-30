import assert from "node:assert/strict";
import { test } from "node:test";
import { packageSecurity } from "../../src/checkers/package-security.ts";
import { RouterError } from "../../src/router.ts";
import { loadSample } from "../../src/samples/load.ts";
import { CheckProblem, type Step, type Tools } from "../../src/types.ts";

const vulnerable = loadSample("package-vulnerable");
const clean = loadSample("package-no-vulnerabilities");
const exists = loadSample("package-exists");
const missing = loadSample("package-missing");
const vulnCount = (vulnerable.body as { vulns: unknown[] }).vulns.length;

const lodash = { ecosystem: "npm", name: "lodash", version: "4.17.21" };
const isOdd = { ecosystem: "npm", name: "is-odd", version: "3.0.1" };
const down = new RouterError("upstream", "x", "down");
const badKey = new RouterError("auth", "x", "bad key");

/** A deps.dev page as Firecrawl returns it. */
const page = (details: unknown, statusCode = 200) => ({
  data: { metadata: { statusCode }, rawHtml: JSON.stringify(details) },
});
const listed = (advisoryKeys?: unknown) => page({ versionKey: {}, advisoryKeys });

function fake(osv: unknown, registry: unknown) {
  const steps: Step[] = [];
  const tools: Tools = {
    async use(step) {
      steps.push(step);
      const answer = step.accept(vulnerable.routeId) ? osv : registry;
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { steps, tools };
}

const read = (osv: unknown, registry: unknown, input: Record<string, string> = lodash) =>
  packageSecurity.read(input, fake(osv, registry).tools);

test("counts the vulnerabilities of a package that exists", async () => {
  assert.deepEqual(await read(vulnerable.body, listed()), {
    actual: vulnCount,
    unit: vulnCount === 1 ? "known vulnerability" : "known vulnerabilities",
    source: { name: "OSV", url: "https://osv.dev/list?ecosystem=npm&q=lodash" },
    matched: "lodash 4.17.21 (npm)",
  });
  const safe = await read(clean.body, exists.body, isOdd);
  assert.equal(safe.actual, 0);
  assert.equal(safe.unit, "known vulnerabilities");
});

test("sends the saved requests and accepts only its routes", async () => {
  const { steps, tools } = fake(clean.body, exists.body);
  await packageSecurity.read({ ecosystem: " NPM ", name: " is-odd ", version: " v3.0.1 " }, tools);
  const [osv, registry] = steps;
  assert.equal(steps.length, 2);
  assert.deepEqual(osv.request.body, (clean.request as Step["request"]).body);
  assert.deepEqual(registry.request.body, (exists.request as Step["request"]).body);
  assert.deepEqual(osv.backupRouteIds, [clean.routeId]);
  assert.deepEqual(registry.backupRouteIds, [exists.routeId]);
  assert.ok(osv.accept(clean.routeId) && !osv.accept(exists.routeId));
  assert.ok(registry.accept(exists.routeId) && !registry.accept(clean.routeId));
});

test("uses each registry's spelling, deps.dev name and version style", async () => {
  const cases = [
    ["pypi", "pypi", "1.0.0", "1.0.0"],
    ["CRATES.IO", "cargo", "1.0.0", "1.0.0"],
    ["go", "go", "1.0.0", "v1.0.0"],
    ["maven", "maven", "1.0.0", "1.0.0"],
    ["nuget", "nuget", "1.0.0", "1.0.0"],
  ];
  for (const [ecosystem, system, osvVersion, depsVersion] of cases) {
    for (const version of ["1.0.0", "v1.0.0"]) {
      const { steps, tools } = fake({}, listed());
      await packageSecurity.read({ ecosystem, name: "a/b:c", version }, tools);
      assert.equal((steps[0].request.body as { version: string }).version, osvVersion);
      assert.equal(
        (steps[1].request.body as { url: string }).url,
        `https://api.deps.dev/v3/systems/${system}/packages/a%2Fb%3Ac/versions/${depsVersion}`,
      );
    }
  }
});

test("a package that does not exist is never safe", async () => {
  const input = { ...lodash, version: "99.0.0" };
  for (const osv of [{}, vulnerable.body, down])
    await assert.rejects(read(osv, missing.body, input), {
      name: "CheckProblem",
      message: "npm has no package lodash with version 99.0.0",
    });
});

test("without the registry, only found vulnerabilities are reported", async () => {
  const unreadable = [
    down,
    null,
    "text",
    [],
    {},
    { data: {} },
    page({ versionKey: {} }, 500),
    page(null),
    page([]),
    page({}),
    { data: { metadata: { statusCode: 200 }, rawHtml: "<html>" } },
    { data: { metadata: { statusCode: 200 } } },
  ];
  for (const registry of unreadable) {
    assert.equal((await read(vulnerable.body, registry)).actual, vulnCount);
    for (const osv of [{}, down])
      await assert.rejects(read(osv, registry), /couldn't confirm/, JSON.stringify(registry));
  }
});

test("without OSV, deps.dev advisories are counted", async () => {
  const badAnswers = [
    down,
    null,
    "text",
    [],
    { vulns: "none" },
    { vulns: null },
    { vulns: [null] },
    { next_page_token: "more" },
    { vulns: [], next_page_token: "more" },
  ];
  for (const osv of badAnswers) {
    const result = await read(osv, listed([{ id: "a" }]));
    assert.equal(result.actual, 1);
    assert.equal(result.unit, "known vulnerability");
    assert.deepEqual(result.source, { name: "deps.dev", url: "https://deps.dev/npm/lodash/4.17.21" });
  }
  assert.equal((await read(down, exists.body, isOdd)).actual, 0);
  for (const registry of [listed(), listed("x")])
    await assert.rejects(read(down, registry), (caught) => caught === down);
  await assert.rejects(read(null, listed()), CheckProblem);
});

test("disagreeing sources give no answer", async () => {
  await assert.rejects(read({}, listed([{ id: "a" }])), /disagree/);
});

test("withdrawn entries are not counted", async () => {
  const osv = { vulns: [{ id: "a" }, { id: "b", withdrawn: "2026-01-01T00:00:00Z" }] };
  assert.equal((await read(osv, listed())).actual, 1);
});

test("a rejected Produck key is passed on from either step", async () => {
  await assert.rejects(read(badKey, exists.body), (caught) => caught === badKey);
  await assert.rejects(read(vulnerable.body, badKey), (caught) => caught === badKey);
  await assert.rejects(read(down, badKey), (caught) => caught === badKey);
});

test("validate explains wrong input", () => {
  const version = "Enter one exact version, such as 4.17.21";
  const name = "Enter the package name, without spaces";
  assert.equal(packageSecurity.validate(lodash), undefined);
  assert.equal(packageSecurity.validate({ ecosystem: "pypi ", name: " django", version: "v4.2 " }), undefined);
  assert.match(packageSecurity.validate({}) ?? "", /^Choose a package registry/);
  assert.match(packageSecurity.validate({ ...lodash, ecosystem: "cpan" }) ?? "", /^Choose a package registry/);
  assert.equal(packageSecurity.validate({ ...lodash, name: " " }), name);
  assert.equal(packageSecurity.validate({ ...lodash, name: "lo dash" }), name);
  for (const value of ["", "^4.0.0", "~4.0", ">=4", "latest", "4.x", "4.*", "4.0 - 5.0", "1,2"])
    assert.equal(packageSecurity.validate({ ...lodash, version: value }), version, value);
});
