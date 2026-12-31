import assert from "node:assert/strict";
import { test } from "node:test";
import { initial } from "../../app/components/account/initial.ts";

test("the avatar shows the first letter as a person sees it, upper-cased", () => {
  assert.equal(initial("arshad"), "A");
  assert.equal(initial("  émile"), "É");
  assert.equal(initial("e\u0301mile"), "E\u0301");
  assert.equal(initial("👩‍🚀 Ada"), "👩‍🚀");
  assert.equal(initial("नीना"), "नी");
});

test("no name gives no letter", () => {
  assert.equal(initial(""), "");
  assert.equal(initial("   "), "");
});
