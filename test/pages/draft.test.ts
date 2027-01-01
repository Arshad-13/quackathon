import assert from "node:assert/strict";
import { test } from "node:test";
import {
  OPEN_KEY,
  beginRelink,
  draftSession,
  draftText,
  handOver,
  linkFor,
  nothingToLose,
  readDraftLink,
  takeOver,
  unlinkDraft,
} from "../../app/components/account/draft.ts";
import { DRAFT_KEY, draftDiffers } from "../../app/components/results/check.ts";
import { readPlanFile, writePlanFile } from "../../src/plan/file.ts";
import { samplePlan } from "../../src/samples/plan.ts";
import type { Plan } from "../../src/types.ts";

function memory() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}
const named = (name: string): Plan => ({ ...samplePlan, name });
const alpha = named("ALPHA"),
  bravo = named("BRAVO");
const A = { id: "a", revision: 1 },
  B = { id: "b", revision: 3 };
/** Two builder tabs that both show ALPHA, opened from plan A. */
function tabs() {
  const store = memory();
  store.setItem(DRAFT_KEY, draftText(alpha, A));
  const one = draftSession(store),
    two = draftSession(store);
  one.open();
  two.open();
  return { store, one, two };
}
const stored = (store: ReturnType<typeof memory>) => store.getItem(DRAFT_KEY)!;

test("the draft with its link still reads as a plain plan", () => {
  const text = draftText(alpha, A);
  assert.deepEqual(readDraftLink(text), A);
  const read = readPlanFile(text);
  assert.ok(read.ok);
  assert.equal(writePlanFile(read.plan), writePlanFile(alpha));
  assert.equal(draftDiffers(text, alpha), false);
});

test("an older draft without a link loads and is not linked", () => {
  const store = memory();
  store.setItem(DRAFT_KEY, writePlanFile(alpha));
  const tab = draftSession(store);
  assert.equal(tab.open(), writePlanFile(alpha));
  assert.equal(tab.link, undefined);
  assert.equal(tab.write(bravo), true);
});

test("a tab never follows or overwrites another tab's plan", () => {
  const { store, one, two } = tabs();
  assert.equal(two.replace(bravo, B), true);
  assert.equal(one.sync(), false);
  assert.deepEqual(one.link, A);
  // Editing tab 1 afterwards keeps BRAVO in storage and tab 1 on plan A.
  assert.equal(one.write(named("ALPHA 2")), false);
  assert.equal(stored(store), draftText(bravo, B));
  assert.deepEqual(one.link, A);
});

test("the person can load the other tab's draft or keep their own", () => {
  const first = tabs();
  first.two.replace(bravo, B);
  first.one.open();
  assert.deepEqual(first.one.link, B);
  const second = tabs();
  second.two.replace(bravo, B);
  assert.equal(second.one.keep(alpha), true);
  assert.equal(stored(second.store), draftText(alpha, A));
});

test("a newer revision saved in another tab is not adopted", () => {
  const { one, two } = tabs();
  two.begin()({ id: "a", revision: 2 });
  two.write(alpha);
  assert.equal(one.sync(), false);
  assert.deepEqual(one.link, A);
});

test("a late save doesn't claim a plan opened meanwhile", () => {
  const { one } = tabs();
  const finish = one.begin();
  one.replace(bravo, B);
  assert.equal(finish({ id: "copy", revision: 1 }), false);
  assert.deepEqual(one.link, B);
});

test("a save links this tab even after edits, but leaves another tab's draft alone", () => {
  const { store, one, two } = tabs();
  const finish = one.begin();
  one.write(named("ALPHA 2"));
  two.open();
  two.replace(bravo, B);
  assert.equal(finish({ id: "copy", revision: 1 }), true);
  assert.equal(one.write(alpha), false);
  assert.equal(stored(store), draftText(bravo, B));
});

test("unlinking drops only that plan's link, without a false alarm in the other tab", () => {
  const { store, one } = tabs();
  unlinkDraft("b", store);
  assert.deepEqual(readDraftLink(stored(store)), A);
  unlinkDraft("a", store);
  assert.equal(readDraftLink(stored(store)), undefined);
  assert.equal(one.sync(), true);
  assert.equal(one.link, undefined);
});

test("a plan saved from the results page links the draft only if it is still that draft", () => {
  const store = memory();
  store.setItem(DRAFT_KEY, draftText(alpha, A));
  assert.deepEqual(linkFor(stored(store), alpha), A);
  assert.equal(linkFor(stored(store), bravo), undefined);
  beginRelink(alpha, store)({ id: "a", revision: 2 });
  assert.equal(readDraftLink(stored(store))?.revision, 2);
  const late = beginRelink(alpha, store);
  store.setItem(DRAFT_KEY, draftText(bravo, B));
  late({ id: "copy", revision: 1 });
  assert.equal(stored(store), draftText(bravo, B));
});

test("odd links and blocked storage are ignored", () => {
  for (const saved of [null, {}, { id: "../x", revision: 1 }, { id: "a" }, { id: "a", revision: "1" }])
    assert.equal(readDraftLink(JSON.stringify({ saved })), undefined);
  assert.equal(readDraftLink("x"), undefined);
  const refuse = () => {
    throw new Error("blocked");
  };
  unlinkDraft("a", { getItem: refuse, setItem: refuse, removeItem: refuse });
});

test("a saved plan is handed to the builder once, with its revision", () => {
  const store = memory();
  handOver(A, samplePlan, store);
  assert.deepEqual(takeOver(store), { link: A, plan: samplePlan });
  assert.equal(takeOver(store), undefined);
  for (const text of ["x", "null", '{"link":{"id":"a","revision":1},"plan":"{}"}']) {
    store.items.set(OPEN_KEY, text);
    assert.equal(takeOver(store), undefined, text);
  }
});

const ask = (over: Partial<Parameters<typeof nothingToLose>[0]>) =>
  nothingToLose({
    plan: alpha,
    link: A,
    example: samplePlan,
    savedCopy: async () => alpha,
    unchanged: () => true,
    ...over,
  });

test("the untouched example is replaced without asking the server", async () => {
  const savedCopy = () => assert.fail("nothing to fetch");
  assert.equal(await ask({ plan: samplePlan, link: undefined, savedCopy }), true);
  assert.equal(await ask({ link: undefined, savedCopy }), false);
});

test("a linked draft is safe to replace only while the saved plan has the same content", async () => {
  const ids: string[] = [];
  const savedCopy = async (id: string) => (ids.push(id), { ...alpha, name: " ALPHA " });
  assert.equal(await ask({ savedCopy }), true);
  assert.deepEqual(ids, ["a"]);
  assert.equal(await ask({ savedCopy: async () => bravo }), false);
});

test("a draft that changed while waiting is asked about", async () => {
  let changed = false;
  const savedCopy = async () => ((changed = true), alpha);
  assert.equal(await ask({ savedCopy, unchanged: () => !changed }), false);
});

test("a failed or slow fetch is asked about", async () => {
  assert.equal(await ask({ savedCopy: () => Promise.reject(new Error("404")) }), false);
  assert.equal(await ask({ savedCopy: () => new Promise<Plan>(() => {}), ms: 5 }), false);
});
