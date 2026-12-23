import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
test("catalog photos load for every pack and sign-in can reveal and hide the password", async ({
  page,
}) => {
  await page.goto("/shop");
  const result = await page.evaluate(async () => {
    const response = await fetch("/api/v1/products?limit=200&variants=true");
    const { data } = (await response.json()) as { data: { image: string }[] };
    const paths = [...new Set(data.map((p) => p.image))];
    await Promise.all(
      paths.map(async (path) => {
        if (!path) throw new Error("A catalog pack has no image");
        const image = new Image();
        image.src = path;
        await image.decode();
      }),
    );
    return { packs: data.length, photos: paths.length };
  });
  expect(result).toEqual({ packs: 96, photos: 64 });
  await page.goto("/login");
  await expect(page.locator("main img[alt='Fresh Shops']")).toBeVisible();
  const input = page.getByLabel("Password", { exact: true });
  await input.fill("sample-entry");
  await expect(input).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(input).toHaveAttribute("type", "text");
  await expect(input).toHaveValue("sample-entry");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(input).toHaveAttribute("type", "password");
  await expect(page).toHaveURL(/\/login$/);
});
test("admin can open the fleet map and sales breakdown", async ({ page }) => {
  await login(page, "admin");
  await expect(page.getByText("Total orders", { exact: true })).toBeVisible();
  if (process.env.ADMIN_PREVIEW)
    await page.screenshot({ path: process.env.ADMIN_PREVIEW });
  await page
    .getByRole("button", { name: "Switch color theme", exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page
    .getByRole("button", { name: "Switch color theme", exact: true })
    .click();
  await page.getByText("Operational metrics", { exact: true }).click();
  await expect(
    page.getByText("Pending refunds", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Toggle admin sidebar" }).click();
  await expect(
    page.getByRole("button", { name: "Toggle admin sidebar" }),
  ).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Toggle admin sidebar" }).click();
  await page
    .getByRole("button", { name: "Live Deliveries", exact: true })
    .click();
  await expect(page.getByLabel("Active delivery map")).toBeVisible();
  await expect(page.getByText("No active deliveries.")).toBeVisible();
  await page.getByRole("button", { name: "Analytics", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Category performance" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Top-selling products" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Customers", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Customers", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
test("mango search opens a single suggestion and submits from any catalog page", async ({
  page,
}) => {
  await page.goto("/shop");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const input = page.getByRole("textbox", { name: "Search groceries" });
  await input.fill(" mang ");
  const match = page
    .getByRole("search")
    .getByRole("link", { name: "Alphonso Mangoes" });
  await expect(match).toHaveCount(1);
  await page.getByRole("button", { name: "Search products" }).click();
  await expect(page).toHaveURL(/shop\?q=mang$/);
  await expect(page.getByRole("article")).toHaveCount(1);
  await input.fill("mang");
  await match.click();
  await expect(page).toHaveURL(/product\/alphonso-mangoes$/);
});
async function creds(role: string) {
  const f = JSON.parse(
    await fs.readFile(".local/browser-fixture.json", "utf8"),
  );
  const text = await fs.readFile(
    path.join(f.dir, ".local/accounts.txt"),
    "utf8",
  );
  const [email, password] = text
    .split(/\r?\n/)
    .find((l) => l.startsWith(role + "@"))!
    .split(" ");
  return { email, password };
}
async function login(p: Page, role: string) {
  const v = await creds(role);
  await p.goto("/login");
  await p.getByLabel("Email address").fill(v.email);
  await p.getByLabel("Password", { exact: true }).fill(v.password);
  await p.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(p).not.toHaveURL(/\/login$/);
}
test("one sign-in page routes customers and administrators by account role", async ({
  page,
}) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Admin panel" })).toHaveCount(0);
  const customer = await creds("customer");
  await page.getByLabel("Email address").fill(customer.email);
  await page.getByLabel("Password", { exact: true }).fill(customer.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "Admin panel" })).toHaveCount(0);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
  await expect(page.getByText("Total orders", { exact: true })).toHaveCount(0);
  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await login(page, "admin");
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/login");
  await expect(page).toHaveURL(/\/admin$/);
});
for (const role of ["warehouse", "dispatch", "delivery", "support"]) {
  test("shared login opens the dashboard for " + role, async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    await login(page, role);
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/admin");
    await expect(page.getByText("This account has the " + role + " role.", { exact: false })).toBeVisible();
  });
}
test("responsive storefront, search, guest basket merge and COD checkout", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Market favorites" }),
  ).toBeVisible();
  await page
    .getByRole("article")
    .first()
    .getByRole("button", { name: "Add", exact: true })
    .click();
  await page.getByRole("button", { name: /My basket/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Gala Apples");
  await page.getByLabel("Close dialog").click();
  await login(page, "customer");
  await page.goto("/checkout");
  await page.getByLabel("Street address").fill("12 Test Market Street");
  await page.getByLabel("Postcode", { exact: true }).fill("000000");
  await expect(page.getByRole("alert")).toContainText(
    "outside the delivery area",
  );
  await expect(
    page.getByRole("button", { name: "Place order" }),
  ).toBeDisabled();
  await page.getByLabel("Postcode", { exact: true }).fill("3060801");
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByRole("heading", { name: "CONFIRMED" })).toBeVisible();
  await expect(page.getByText("12 Test Market Street, 3060801")).toBeVisible();
  await page.getByRole("button", { name: "Add these items to basket" }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "Order items added to basket" })
    .waitFor();
  await page.goto("/checkout");
  await expect(
    page.getByLabel("Use an address").locator("option:checked"),
  ).toContainText("12 Test Market Street");
  await expect(page.getByRole("button", { name: "Place order" })).toBeEnabled();
  await page.getByLabel("Use an address").selectOption("new");
  await expect(page.getByLabel("Street address")).toHaveValue("");
  await page.goto("/");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("link", { name: "Shop the harvest" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByLabel("Search groceries").fill("broccoli");
  await page.getByLabel("Search groceries").press("Enter");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "Broccoli", exact: true }),
  ).toBeVisible();
});
test("two browsers exchange chat, GPS and WebRTC media", async ({
  browser,
  request,
  baseURL,
}) => {
  const auth = async (role: string) =>
    (
      await (
        await request.post("/api/v1/auth/login", {
          headers: { "X-Fresh-Request": "1", Origin: baseURL! },
          data: await creds(role),
        })
      ).json()
    ).data;
  const customer = await auth("customer"),
    admin = await auth("admin"),
    delivery = await auth("delivery");
  async function call(
    method: string,
    route: string,
    token: string,
    body?: any,
  ) {
    const r = await request.fetch("/api/v1" + route, {
      method,
      headers: {
        Origin: baseURL!,
        Authorization: "Bearer " + token,
        "X-Fresh-Request": "1",
      },
      data: body,
    });
    expect(r.ok(), route + " " + r.status()).toBeTruthy();
    return r.status() === 204 ? null : (await r.json()).data;
  }
  const [p] = await call("GET", "/products", customer.access),
    [s] = await call("GET", "/slots", customer.access);
  const a = await call("POST", "/addresses", customer.access, {
    label: "Door",
    line: "12 Example Road",
    lat: 27.72,
    lng: 85.33,
    postcode: "3060801",
  });
  await call("PUT", "/basket", customer.access, {
    lines: [{ product: p._id, qty: 1 }],
  });
  const o = await call("POST", "/orders", customer.access, {
    key: randomUUID(),
    slot: s._id,
    address: a._id,
    method: "COD",
  });
  for (const status of ["PREPARING", "PACKED", "PARTNER_ASSIGNED"])
    await call("POST", "/orders/" + o._id + "/status", admin.access, {
      status,
      partner: delivery.user.id,
    });
  const c = await browser.newContext({
      baseURL,
      permissions: ["microphone", "camera"],
    }),
    d = await browser.newContext({
      baseURL,
      permissions: ["microphone", "camera", "geolocation"],
      geolocation: { latitude: 27.7172, longitude: 85.324 },
    });
  const manager = await browser.newContext({ baseURL });
  try {
    const panel = await manager.newPage();
    await login(panel, "admin");
    await expect(panel).toHaveURL(/\/admin$/);
    await panel.getByLabel("Find an order").fill(o._id);
    await panel.getByLabel("Find an order").press("Enter");
    await panel.getByRole("link", { name: "View live location" }).click();
    await expect(
      panel.getByRole("heading", { name: "Order #" + o._id.slice(-6) }),
    ).toBeVisible();
    await expect(
      panel.getByText("12 Example Road, 3060801", { exact: true }),
    ).toBeVisible();
    await expect(
      panel.getByText("Market delivery", { exact: true }),
    ).toBeVisible();
    const cp = await c.newPage(),
      dp = await d.newPage();
    await Promise.all([login(cp, "customer"), login(dp, "delivery")]);
    await Promise.all([cp.goto("/track"), dp.goto("/dashboard")]);
    await Promise.all([
      cp.getByRole("link", { name: new RegExp(o._id.slice(-6)) }).click(),
      dp.getByRole("link", { name: new RegExp(o._id.slice(-6)) }).click(),
    ]);
    await dp
      .getByRole("textbox", { name: "Message", exact: true })
      .fill("At the market entrance");
    await dp.getByLabel("Send message").click();
    await expect(cp.getByText("At the market entrance")).toBeVisible();
    await dp
      .getByRole("button", { name: "Share GPS for this delivery" })
      .click();
    await expect(cp.getByText(/GPS update/)).toBeVisible();
    await dp.bringToFront();
    await d.setGeolocation({ latitude: 27.718, longitude: 85.326 });
    await expect
      .poll(
        async () =>
          (await call("GET", "/tracking/" + o._id, customer.access)).point
            .coordinates,
        { timeout: 20000 },
      )
      .toEqual([85.326, 27.718]);
    await expect(cp.locator("#delivery-map")).toContainText("27.71800");
    await expect(cp.locator("#delivery-map")).toContainText("1.3 km remaining");
    await expect(cp.locator("#delivery-map path.delivery-road")).toBeVisible();
    await expect(panel.locator("#delivery-map")).toContainText("27.71800", {
      timeout: 15000,
    });
    await cp
      .locator(
        ".leaflet-tile-loaded, #delivery-map p:has-text('tiles are unavailable')",
      )
      .first()
      .waitFor({ timeout: 30000 });
    await cp.waitForFunction(() => {
      const tiles = Array.from(
        document.querySelectorAll<HTMLImageElement>(
          "#delivery-map img.leaflet-tile",
        ),
      );
      return tiles.length > 0 && tiles.every((tile) => tile.complete);
    });
    await cp
      .locator("#delivery-map")
      .evaluate((el) =>
        el
          .getAnimations({ subtree: true })
          .forEach((animation) => animation.finish()),
      );
    await cp
      .locator("#delivery-map")
      .screenshot({ path: ".local/kathmandu-delivery.png" });
    await dp.getByLabel("Start video call").click();
    await expect(cp.getByText("Incoming video call")).toBeVisible();
    await cp.getByRole("button", { name: "Accept", exact: true }).click();
    await expect
      .poll(() =>
        cp
          .locator("video")
          .first()
          .evaluate((v: HTMLVideoElement) => v.readyState),
      )
      .toBeGreaterThanOrEqual(2);
    await expect
      .poll(() =>
        dp
          .locator("video")
          .first()
          .evaluate((v: HTMLVideoElement) => v.readyState),
      )
      .toBeGreaterThanOrEqual(2);
    await dp.getByLabel("End call").click();
    await expect(cp.getByLabel("End call")).toBeHidden();
    await call("POST", "/orders/" + o._id + "/status", delivery.access, {
      status: "DELIVERY_FAILED",
    });
    await expect(dp.locator("#delivery-map")).toHaveCount(0);
  } finally {
    await c.close();
    await d.close();
    await manager.close();
  }
});
test("mobile GPS picker saves a confirmed pin and supports manual entry after denial", async ({
  browser,
  baseURL,
}) => {
  const c = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    permissions: ["geolocation"],
    geolocation: { latitude: 27.72, longitude: 85.33 },
  });
  try {
    const p = await c.newPage();
    await login(p, "customer");
    await p.getByRole("button", { name: /Delivering to/ }).click();
    const dialog = p.getByRole("dialog");
    await dialog
      .getByRole("button", { name: "Detect current location" })
      .click();
    await expect(dialog.getByLabel("Street address")).toHaveValue(
      "Fixture Market Road, Kathmandu",
    );
    await dialog.getByLabel("Landmark").fill("Test gate");
    await dialog.getByRole("button", { name: "Confirm location" }).click();
    await expect(dialog).toHaveCount(0);
    await p.reload();
    await p.getByRole("button", { name: /Delivering to/ }).click();
    await expect(dialog.getByLabel("Saved addresses")).toContainText(
      "Fixture Market Road",
    );
    await p.evaluate(() => {
      Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
        configurable: true,
        value: (_ok: any, fail: any) => fail({ code: 1 }),
      });
    });
    await dialog
      .getByRole("button", { name: "Detect current location" })
      .click();
    await expect(dialog.getByRole("status")).toContainText("Permission denied");
    await dialog.getByLabel("Street address").fill("Manual fixture street");
    await dialog.getByLabel("Postal code").fill("3070210");
    await dialog.getByRole("button", { name: "Confirm location" }).click();
    await expect(dialog).toHaveCount(0);
  } finally {
    await c.close();
  }
});
