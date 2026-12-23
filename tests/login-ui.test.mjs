import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.FRESH_TEST_URL || "http://127.0.0.1:5173";
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  args: ["--no-sandbox"],
});
async function mockPage(role, { basketFailure = false, verified = true } = {}) {
  const context = await browser.newContext();
  const page = await context.newPage();
  let logged = false;
  const session = {
    user: {
      id: "test-" + role,
      name: "Test Account",
      email: role + "@example.test",
      role,
      verified,
    },
    access: "test-token",
  };
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let status = 200;
    let body = { data: [], meta: { total: 0 } };
    if (path.endsWith("/auth/refresh")) {
      status = logged ? 200 : 401;
      body = logged ? { data: session } : { error: "Session expired." };
    } else if (path.endsWith("/auth/login")) {
      logged = true;
      body = { data: session };
    } else if (path.endsWith("/auth/logout")) {
      logged = false;
      status = 200;
      body = { data: "Signed out" };
    } else if (path.endsWith("/basket")) {
      status = basketFailure ? 503 : 200;
      body = basketFailure
        ? { error: "Basket unavailable" }
        : { data: { lines: [], saved: [] } };
    } else if (path.includes("/admin/")) {
      status = 503;
      body = { error: "Mocked backend" };
    }
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  return { context, page, session };
}
async function signIn(page, session, entry) {
  await page.goto(base + entry);
  await page.waitForURL(url => url.pathname === "/login");
  await page.getByRole("heading", {name: "Welcome back"}).waitFor();
  await page.getByLabel("Email address").fill(session.user.email);
  await page.getByLabel("Password", { exact: true }).fill("mock-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
for (const [role, entry, destination] of [
  ["customer", "/login", "/"],
  ["customer", "/admin", "/"],
  ["customer", "/checkout", "/checkout"],
  ["admin", "/login", "/admin"],
  ["admin", "/checkout", "/admin"],
  ["warehouse", "/login", "/dashboard"],
  ["dispatch", "/login", "/dashboard"],
  ["delivery", "/login", "/dashboard"],
  ["support", "/login", "/dashboard"],
]) {
  test(role + " from " + entry + " signs in at " + destination, async () => {
    const { context, page, session } = await mockPage(role);
    try {
      await signIn(page, session, entry);
      await page.waitForURL(base + destination);
      assert.equal(new URL(page.url()).pathname, destination);
      if (role === "customer" && entry === "/admin") {
        assert.equal(
          await page.getByRole("link", { name: "Admin panel" }).count(),
          0,
        );
        await page.goto(base + "/admin");
        await page.getByRole("heading", { name: "Admin panel" }).waitFor();
      }
    } finally {
      await context.close();
    }
  });
}
test("basket failure does not prevent authentication", async () => {
  const { context, page, session } = await mockPage("customer", {
    basketFailure: true,
  });
  try {
    await signIn(page, session, "/login");
    await page.waitForURL(base + "/");
    await page
      .getByText(
        "Signed in. Basket is temporarily unavailable; reload to retry.",
      )
      .waitFor();
  } finally {
    await context.close();
  }
});
test("unverified customer can request a verification link from their account", async () => {
  const { context, page, session } = await mockPage("customer", {
    verified: false,
  });
  try {
    await signIn(page, session, "/account");
    await page.waitForURL(base + "/account");
    await page
      .getByRole("button", { name: "Resend verification email" })
      .waitFor();
  } finally {
    await context.close();
  }
});
test("sign out returns to public storefront and protected account requires login again", async () => {
  const { context, page, session } = await mockPage("customer");
  try {
    await signIn(page, session, "/account");
    await page.waitForURL(base + "/account");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL(base + "/");
    await page.goto(base + "/account");
    await page.waitForURL(base + "/login");
  } finally {
    await context.close();
  }
});
test.after(async () => {
  await browser.close();
});
