import assert from "node:assert/strict";
import { test } from "node:test";
import { loginDestination } from "../frontend/src/loginDestination.ts";

test("administrator is sent to admin, not a customer page", () => {
  assert.equal(loginDestination("admin"), "/admin");
  assert.equal(loginDestination("admin", "/checkout"), "/admin");
  assert.equal(loginDestination("admin", "/admin?view=Orders"), "/admin?view=Orders");
});

test("customers can resume customer-only routes", () => {
  assert.equal(loginDestination("customer"), "/");
  assert.equal(loginDestination("customer", "/checkout"), "/checkout");
  assert.equal(loginDestination("customer", "/orders/123?tab=details"), "/orders/123?tab=details");
});

test("customers cannot be redirected into staff or external routes", () => {
  for (const from of ["/admin", "/dashboard", "//example.com", "https://example.com", "/login", 42]) {
    assert.equal(loginDestination("customer", from), "/");
  }
});

test("all other staff use the operations dashboard", () => {
  for (const role of ["warehouse", "dispatch", "delivery", "support"] as const) {
    assert.equal(loginDestination(role, "/admin"), "/dashboard");
  }
});
