import { test } from "node:test";
import assert from "node:assert/strict";
import { totals, matches } from "../dist/orders.js";
test("minor-unit totals apply discounts before taxes", () =>
  assert.deepEqual(totals(50000, 10, 500), {
    subtotal: 50000,
    discount: 5000,
    tax: 2250,
    fee: 4640,
    total: 51890,
  }));
test("delivery threshold and signatures", () => {
  assert.equal(totals(79839, 0, 0).fee, 4640);
  assert.equal(totals(79840, 0, 0).fee, 0);
  assert.ok(matches("aabb", "aabb"));
  assert.ok(!matches("abcd", "åbcd"));
});
