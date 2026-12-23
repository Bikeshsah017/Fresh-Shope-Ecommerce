import { test } from "node:test";
import assert from "node:assert/strict";
import { devAccounts } from "../dist/devAccounts.js";
test("development accounts provision six independent roles and use owner-provided credentials", () => {
  const accounts = devAccounts({ NODE_ENV: "test", DEV_ADMIN_EMAIL: "owner@example.test", DEV_ADMIN_PASSWORD: "a-private-fixture-password" });
  assert.equal(accounts.length, 6);
  assert.equal(accounts.find(a => a.role === "admin")?.email, "owner@example.test");
  assert.equal(accounts.find(a => a.role === "admin")?.password, "a-private-fixture-password");
  assert.equal(new Set(accounts.map(a => a.password)).size, 6);
  assert.throws(() => devAccounts({ NODE_ENV: "production" }));
  assert.throws(() => devAccounts({ DEV_ADMIN_EMAIL: "customer@fresh.example" }));
  assert.throws(() => devAccounts({ DEV_ADMIN_PASSWORD: "short" }));
});
