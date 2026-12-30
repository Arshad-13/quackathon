import assert from "node:assert/strict";
import { test } from "node:test";
import { shown } from "../../app/components/results/reading.ts";

test("readings have at most 2 decimals", () => {
  assert.equal(shown(93.4567, 86), 93.46);
  assert.equal(shown(141.7, 150), 141.7);
  assert.equal(shown(0.004, 10), 0);
  assert.equal(shown(2, 0), 2);
});

test("rounding never moves a reading onto or across its limit", () => {
  assert.equal(shown(86.001, 86), 86.001);
  assert.equal(shown(85.999, 86), 85.999);
  assert.equal(shown(0.004, 0), 0.004);
  assert.equal(shown(-0.004, 0), -0.004);
  assert.equal(shown(86, 86), 86);
});
