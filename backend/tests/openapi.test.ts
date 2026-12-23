import { test } from "node:test";
import assert from "node:assert/strict";
import { specification } from "../dist/openapi.js";

test("API inventory includes admin aliases, geo, and resend routes", () => {
  const { paths } = specification();
  for (const path of [
    "/admin/dashboard",
    "/admin/analytics",
    "/admin/orders",
    "/admin/payments",
  ])
    assert.ok(paths[path].get);
  assert.ok(paths["/auth/resend-verification"].post);
  assert.ok(paths["/geo/service"].post);
  assert.ok(!Object.keys(paths).some((p) => p.includes(",")));
});
