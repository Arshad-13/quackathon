import assert from "node:assert/strict";
import { test } from "node:test";
import { companyStatus } from "../../src/checkers/company-status.ts";
import { loadSample } from "../../src/samples/load.ts";
import { CheckProblem, type Step } from "../../src/types.ts";

const active = loadSample("company-active");
const missing = loadSample("company-missing");
const input = { name: "Infosys Limited" };
type Entity = { legalName: { name: string }; status?: string; jurisdiction: string };
type RecordData = { id: string; attributes: { lei: string; entity: Entity; registration: { status: string } } };
const captured = active.body as { data: RecordData[] };

function record(index: number, name: string, status: string | undefined = "ACTIVE", leiStatus = "ISSUED"): RecordData {
  const id = String(index).padStart(20, "0");
  return { id, attributes: { lei: id, entity: { legalName: { name }, status, jurisdiction: "IN" },
    registration: { status: leiStatus } } };
}

function page(data: RecordData[], total = data.length, currentPage = 1) {
  return { data, meta: { pagination: { total, currentPage, perPage: 5, lastPage: Math.max(1, Math.ceil(total / 5)) } } };
}

test("reads a captured active record, normalizes names, and checks subsequent pages", async () => {
  const calls: Step[] = [];
  const result = await companyStatus.read({ name: "  infoSYs   LIMITED " }, {
    async use(step) {
      calls.push(step);
      assert.ok(step.accept(active.routeId));
      assert.ok(!step.accept("gleif:get:/fuzzycompletions"));
      const query = step.request.query;
      assert.equal(query?.["filter[entity.legalName]"], "infoSYs LIMITED");
      assert.equal(query?.["page[size]"], "5");
      if (calls.length === 1) {
        assert.equal(query?.["page[number]"], undefined);
        return active.body;
      }
      assert.equal(query?.["page[number]"], String(calls.length));
      const current = calls.length;
      const data = Array.from({ length: current === 4 ? 2 : 5 }, (_, i) =>
        record(current * 10 + i, `Other Infosys Limited ${current}-${i}`));
      return page(data, 17, current);
    },
  });
  assert.equal(calls.length, 4);
  assert.equal(result.actual, "ACTIVE");
  assert.equal(result.source.url, `https://api.gleif.org/api/v1/lei-records/${captured.data[0].id}`);
  assert.match(result.matched ?? "", /INFOSYS LIMITED .*ISSUED/);
});

test("separates legal entity status from LEI registration", async () => {
  for (const [status, lei] of [["ACTIVE", "LAPSED"], ["INACTIVE", "ISSUED"]]) {
    const result = await companyStatus.read(input, { use: async () => page([record(1, input.name, status, lei)]) });
    assert.equal(result.actual, status);
    assert.match(result.matched ?? "", new RegExp(lei));
  }
});

test("rejects unknown companies and similar legal names", async () => {
  for (const body of [missing.body, page([captured.data[1]]), page([])])
    await assert.rejects(companyStatus.read(input, { use: async () => body }), /no legal entity with this exact name/);
});

test("rejects duplicate exact names, even on later pages", async () => {
  const first = page([record(1, input.name), ...[2, 3, 4, 5].map((i) => record(i, "Other Company"))], 6);
  const last = page([record(6, input.name.toUpperCase())], 6, 2);
  for (const late of [true, false]) {
    const duplicate = page([record(1, input.name), record(6, input.name.toUpperCase())]);
    await assert.rejects(companyStatus.read(input, {
      use: async (step) => late ? (step.request.query?.["page[number]"] ? last : first) : duplicate,
    }), /more than one legal entity/);
  }
});

test("rejects missing, unknown and identifier-only entity statuses", async () => {
  for (const status of [undefined, "NULL", "ISSUED", "LAPSED"]) {
    const entry = record(1, input.name);
    entry.attributes.entity.status = status;
    await assert.rejects(companyStatus.read(input, { use: async () => page([entry]) }), /does not report/);
  }
});

test("rejects malformed searches, incomplete pages and failed requests", async () => {
  for (const body of [null, {}, [], { data: [] }, page([], 5), { ...page([]), errors: [] },
    { ...page([]), data: [null] }, active.body])
    await assert.rejects(companyStatus.read(input, { use: async () => body }), CheckProblem);
  const failure = new Error("request failed");
  await assert.rejects(companyStatus.read(input, {
    use: async (step) => {
      if (step.request.query?.["page[number]"]) throw failure;
      return active.body;
    },
  }), (caught) => caught === failure);
  assert.ok(companyStatus.validate({ name: " " }));
});

/** Serves a search with the given total, holding the wanted company on the first page. */
function search(total: number) {
  const calls: Step[] = [];
  const use = async (step: Step) => {
    calls.push(step);
    const current = calls.length;
    const data = Array.from({ length: Math.min(5, total - (current - 1) * 5) }, (_, i) =>
      record(current * 10 + i, current === 1 && i === 0 ? input.name : `Other Company ${current}-${i}`));
    return page(data, total, current);
  };
  return { calls, use };
}

test("refuses more than 8 pages after one request and still reads 8", async () => {
  for (const total of [41, 11_443]) {
    const many = search(total);
    await assert.rejects(companyStatus.read(input, many), /Too many companies match this name/);
    assert.equal(many.calls.length, 1);
  }
  const most = search(40);
  assert.equal((await companyStatus.read(input, most)).actual, "ACTIVE");
  assert.equal(most.calls.length, 8);
});

test("searches without commas and matches the name as typed", async () => {
  const name = "Amazon.com, Inc.";
  const result = await companyStatus.read({ name }, {
    async use(step) {
      assert.equal(step.request.query?.["filter[entity.legalName]"], "Amazon.com Inc.");
      return page([record(1, "Amazon.com Inc."), record(2, "AMAZON.COM, INC.")]);
    },
  });
  assert.match(result.matched ?? "", /AMAZON\.COM, INC\. \(LEI 0{19}2/);
  const never = { use: async () => assert.fail("searched") };
  for (const blank of [",", " , ,, "]) {
    assert.ok(companyStatus.validate({ name: blank }));
    await assert.rejects(companyStatus.read({ name: blank }, never), /full legal name/);
  }
});

test("passes over annulled and duplicate records", async () => {
  for (const cancelled of ["ANNULLED", "DUPLICATE"]) {
    const extra = record(1, input.name, "INACTIVE", cancelled);
    const result = await companyStatus.read(input, { use: async () => page([extra, record(2, input.name)]) });
    assert.equal(result.actual, "ACTIVE");
    await assert.rejects(companyStatus.read(input, { use: async () => page([extra]) }),
      /no legal entity with this exact name/);
    extra.attributes.lei = "wrong";
    await assert.rejects(companyStatus.read(input, { use: async () => page([extra]) }), /readable/);
  }
});
