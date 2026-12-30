import assert from "node:assert/strict";
import { test } from "node:test";
import { paperStatus } from "../../src/checkers/paper-status.ts";
import { RouterError } from "../../src/router.ts";
import { loadSample } from "../../src/samples/load.ts";
import { CheckProblem, type Step, type Tools } from "../../src/types.ts";

type Work = { id: string; title: string; publication_year: number };

const ok = loadSample("paper-ok");
const retracted = loadSample("paper-retracted");
const missing = loadSample("paper-missing");
const input = { doi: "10.1038/nature14539" };
const record = { doi: "https://doi.org/10.1038/NATURE14539", is_retracted: false };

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

const read = (answer: unknown) => paperStatus.read(input, fake(answer).tools);

test("reads a paper that stands and one that is retracted", async () => {
  const [work] = (ok.body as { results: Work[] }).results;
  assert.deepEqual(await paperStatus.read(input, fake(ok.body).tools), {
    actual: false,
    source: { name: "OpenAlex", url: work.id },
    matched: `${work.title} (${work.publication_year})`,
  });
  const link = { doi: "https://doi.org/10.1016/S0140-6736(97)11096-0" };
  assert.equal((await paperStatus.read(link, fake(retracted.body).tools)).actual, true);
});

test("sends the saved request for every way of writing a DOI", async () => {
  const forms = [
    " 10.1038/Nature14539 ",
    "https://doi.org/10.1038/nature14539",
    "HTTP://DX.DOI.ORG/10.1038/nature14539",
    "DOI: 10.1038/nature14539",
    "https://www.doi.org/10.1038/nature14539",
    "https://doi.org/10.1038/nature14539?utm=x#top",
    "https://doi.org/10.1038%2Fnature14539",
    "10.1038/nature14539.",
    "doi:10.1038/nature14539,;:",
  ];
  for (const doi of forms) {
    const { steps, tools } = fake(ok.body);
    assert.equal(paperStatus.validate({ doi }), undefined);
    await paperStatus.read({ doi }, tools);
    assert.equal(steps.length, 1);
    assert.deepEqual(steps[0].request, ok.request);
    assert.deepEqual(steps[0].backupRouteIds, [ok.routeId]);
    assert.ok(steps[0].accept(ok.routeId));
    assert.ok(!steps[0].accept("openalex:get:/authors"));
  }
});

test("a broken %-code in a link is kept, not thrown", async () => {
  const { steps, tools } = fake({ results: [{ ...record, doi: "https://doi.org/10.1038/a%zz" }] });
  await paperStatus.read({ doi: "https://doi.org/10.1038/a%zz" }, tools);
  assert.equal(steps[0].request.query?.filter, "doi:10.1038/a%zz");
  assert.match(paperStatus.validate({ doi: "https://doi.org/10.1038/a%2Cb" }) ?? "", /contains/);
});

test('a DOI ending in "2-#" matches its OpenAlex link', async () => {
  const doi = "10.1002/(sici)1096-8644(199811)107:3<279::aid-ajpa4>3.0.co;2-#";
  const answer = { results: [{ doi: `https://doi.org/${doi}`, is_retracted: true }] };
  assert.equal((await paperStatus.read({ doi }, fake(answer).tools)).actual, true);
});

test("a DOI that OpenAlex does not have gives no answer", async () => {
  const other = { results: [{ ...record, doi: "https://doi.org/10.1/other" }, { is_retracted: false }, null] };
  for (const answer of [missing.body, other])
    await assert.rejects(read(answer), { name: "CheckProblem", message: "OpenAlex has no paper with this DOI" });
});

test("refuses badly formed answers", async () => {
  const answers = [
    null,
    "text",
    [],
    {},
    { results: "none" },
    { results: [{ doi: record.doi }] },
    { results: [{ ...record, is_retracted: "false" }] },
    { results: [{ ...record, is_retracted: true }, { ...record, is_retracted: null }] },
  ];
  for (const answer of answers) await assert.rejects(read(answer), CheckProblem, JSON.stringify(answer));
});

test("any retracted match wins, and missing details are handled", async () => {
  const id = "https://openalex.org/W2";
  const both = await read({ results: [record, { ...record, id, is_retracted: true }] });
  assert.equal(both.actual, true);
  assert.equal(both.source.url, id);

  const bare = await read({ results: [{ ...record, id: "https://example.com/W1" }] });
  assert.equal(bare.source.url, "https://openalex.org");
  assert.equal(bare.matched, "Paper with DOI 10.1038/nature14539");
  assert.equal((await read({ results: [{ ...record, title: "A study" }] })).matched, "A study");
});

test("router errors pass through", async () => {
  const error = new RouterError("upstream", "x", "down");
  await assert.rejects(read(error), (caught) => caught === error);
});

test("validate explains wrong input", () => {
  const shape = "Enter a DOI, such as 10.1038/nature14539";
  const symbols = 'Enter one DOI. We can\'t look up a DOI that contains "," or "|"';
  for (const doi of ["", "nature14539", "10.1038", "10.1038/", "10.1038/na ture"])
    assert.equal(paperStatus.validate({ doi }), shape, doi);
  assert.equal(paperStatus.validate({}), shape);
  assert.equal(paperStatus.validate({ doi: "10.1038/a,10.1038/b" }), symbols);
  assert.equal(paperStatus.validate({ doi: "10.1038/a|b" }), symbols);
});
