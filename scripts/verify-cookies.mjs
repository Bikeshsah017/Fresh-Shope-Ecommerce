import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright";

export async function verifyCookies({
  store,
  staff,
  api,
  email,
  password,
  local = false,
}) {
  for (const origin of [store, staff, api]) {
    assert.equal(new URL(origin).origin, origin);
    assert.equal(new URL(origin).protocol, "https:");
  }
  assert(email && password, "Set the test administrator email and password");
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    args: local
      ? [
          "--no-proxy-server",
          "--host-resolver-rules=MAP *.fresh.test 127.0.0.1",
        ]
      : [],
  });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: local });
    const page = await context.newPage();
    async function checkPortal(title) {
      assert((await page.title()).includes(title));
      const result = await page.evaluate(async () => {
        const missing = await fetch("/api/missing");
        const handshake = await fetch("/socket.io/?EIO=4&transport=polling");
        return {
          status: missing.status,
          type: missing.headers.get("content-type"),
          handshake: await handshake.text(),
        };
      });
      assert.equal(result.status, 404);
      assert.match(result.type, /application\/json/);
      assert.match(result.handshake, /^0\{"sid":/);
    }
    page.setDefaultTimeout(45000);
    await page.goto(store + "/login");
    assert.equal(new URL(page.url()).origin, store);
    await checkPortal("Fresh Market");
    const account = page.locator(".auth-fields");
    await account.getByLabel("Email address").waitFor();
    assert.equal(await account.locator("input").count(), 2);
    if (local) {
      await account.getByRole("link", { name: "Create account" }).click();
      await account.getByRole("heading", { name: "Create your account" }).waitFor();
      assert.equal(await account.locator("input").count(), 2);
      await account.getByRole("link", { name: "Sign in", exact: true }).click();
      await page.waitForURL(store + "/login");
    }
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(staff + "/admin");
    const dashboard = page.getByRole("heading", {
      name: "Dashboard",
      exact: true,
    });
    await dashboard.waitFor();
    await checkPortal("Staff portal");
    assert.equal(await page.getByRole("link", { name: "View storefront" }).getAttribute("href"), store);
    const cookie = async () => {
      const c = (
        await context.cookies(api + "/api/v1/auth/staff/refresh")
      ).find((c) => c.name === "fresh_staff_session");
      assert(
        c?.secure &&
          c.httpOnly &&
          c.domain === new URL(api).hostname &&
          c.path === "/api/v1/auth",
      );
      return c.value;
    };
    const before = await cookie();
    await page.reload();
    await dashboard.waitFor();
    assert(before !== (await cookie()), "The staff session didn't rotate");
    const result = await page.evaluate(
      async (api) =>
        (
          await fetch(api + "/api/v1/auth/staff/logout", {
            method: "POST",
            credentials: "include",
            headers: { "X-Fresh-Request": "1", "X-Fresh-App": "staff" },
          })
        ).status,
      api,
    );
    assert.equal(result, 204);
    assert(
      !(await context.cookies()).some((c) => c.name === "fresh_staff_session"),
    );
    console.log("Staff login, secure cookie, refresh and logout passed.");
  } finally {
    await browser.close();
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env;
  await verifyCookies({
    store: env.CLIENT_URL,
    staff: env.STAFF_CLIENT_ORIGINS,
    api: env.CLIENT_URL,
    email: env.VERIFY_EMAIL,
    password: env.VERIFY_PASSWORD,
  });
}
