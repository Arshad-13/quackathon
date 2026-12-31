import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LINK_KEY,
  OPEN_KEY,
  clearLink,
  handOver,
  linkVersion,
  readLink,
  takeOver,
  writeLink,
} from "../../app/components/account/link.ts";
import { samplePlan } from "../../src/samples/plan.ts";

function memory() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}
const refuse = () => {
  throw new Error("blocked");
};
const blocked = { getItem: refuse, setItem: refuse, removeItem: refuse };

test("the link is kept, read and dropped", () => {
  const store = memory();
  assert.equal(readLink(store), undefined);
  writeLink("p1", store);
  assert.equal(readLink(store), "p1");
  clearLink(undefined, store);
  assert.equal(readLink(store), undefined);
});

test("a gone plan only drops its own link", () => {
  const store = memory();
  writeLink("p1", store);
  const before = linkVersion();
  clearLink("p2", store);
  assert.equal(readLink(store), "p1");
  assert.equal(linkVersion(), before);
  clearLink("p1", store);
  assert.equal(readLink(store), undefined);
  // A save still in flight can tell that it must not link again.
  assert.notEqual(linkVersion(), before);
});

test("odd ids and blocked storage are ignored", () => {
  const store = memory();
  writeLink("../account", store);
  assert.equal(store.items.size, 0);
  store.items.set(LINK_KEY, "a b");
  assert.equal(readLink(store), undefined);
  assert.equal(readLink(blocked), undefined);
  writeLink("p1", blocked);
  clearLink("p1", blocked);
  clearLink(undefined, blocked);
});

test("a saved plan is handed to the builder once", () => {
  const store = memory();
  handOver("p1", samplePlan, store);
  assert.deepEqual(takeOver(store), { id: "p1", plan: samplePlan });
  assert.equal(takeOver(store), undefined);
  for (const text of ["x", "null", '{"id":"p1","plan":"{}"}', '{"id":5,"plan":""}']) {
    store.items.set(OPEN_KEY, text);
    assert.equal(takeOver(store), undefined, text);
  }
  assert.equal(takeOver(blocked), undefined);
  assert.throws(() => handOver("p1", samplePlan, blocked));
});
