import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
test("storefront keeps its light palette and photos on a dark device", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const root = page.locator("html");
  await expect(root).toHaveAttribute("data-theme", "light");
  await expect(root).toHaveCSS("color-scheme", /only light|light only/);
  await expect(root).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.locator("header")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.locator(".hero")).toHaveCSS("background-color", "rgb(255, 241, 196)");
  await expect(page.locator(".hero h1")).toHaveCSS("color", "rgb(16, 63, 43)");
  await expect(page.locator(".departments span").first()).toHaveCSS("background-color", "rgb(252, 231, 220)");
  await expect(page.locator(".departments span").first()).toHaveCSS("isolation", "isolate");
  await expect(page.locator("header .brand-symbol img")).toHaveCSS("mix-blend-mode", "normal");
  await expect(page.locator("meta[name=darkreader-lock]")).toHaveCount(1);
  if (process.env.STORE_PREVIEW) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({ path: process.env.STORE_PREVIEW });
  }
  const toggle = page.getByRole("button", { name: "Switch color theme" });
  await toggle.click();
  await expect(root).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".hero")).toHaveCSS("background-color", "rgb(255, 241, 196)");
  await toggle.click();
  await expect(root).toHaveAttribute("data-theme", "light");
});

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
  await expect(page.locator(".auth-fields input")).toHaveCount(2);
  await expect(page.getByLabel("Email address")).toBeVisible();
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
test("homepage stays usable when no banners or featured flags exist", async ({ page }) => {
  await page.route("**/api/v1/banners", route => route.fulfill({ json: { data: [] } }));
  await page.route("**/api/v1/products?**", async route => {
    const response = await route.fetch();
    const json = await response.json();
    for (const item of json.data) item.featured = false;
    await route.fulfill({ response, json });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Shop by category" })).toBeVisible();
  await expect(page.locator(".products article.product")).toHaveCount(8);
  await page.getByRole("link", { name: "Shop all", exact: true }).last().click();
  await expect(page).toHaveURL(/\/shop$/);
});

test("admin can open the fleet map and sales breakdown", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await login(page, "admin");
  await expect(page.locator("html")).toHaveCSS("color-scheme", /only light|light only/);
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(245, 248, 246)");
  await expect(page.locator("meta[name=darkreader-lock]")).toHaveCount(1);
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
  await p.goto("http://127.0.0.1:4063/login");
  await p.getByLabel("Email address").fill(v.email);
  await p.getByLabel("Password", { exact: true }).fill(v.password);
  await p.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(p).not.toHaveURL(/\/login$/);
}
test("one login routes each role and public sign-up stays in the shop", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4064/admin");
  await expect(page).toHaveURL(/4063[/]login/);
  await page.getByRole("link", { name: "Create account" }).click();
  await expect(page).toHaveURL(/4063[/]login[?]mode=signup/);
  await expect(page.locator(".auth-fields input")).toHaveCount(3);
  await expect(page.getByLabel("Display name")).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveCount(0);
  for (const [role, title] of [
    ["admin", "Dashboard"],
    ["warehouse", "Warehouse"],
    ["dispatch", "Delivery management"],
    ["support", "Customer support"],
    ["delivery", "Delivery partner"],
  ]) {
    await login(page, role);
    await expect(page).toHaveURL(
      role === "admin" ? /4064[/]admin$/ : /4064[/]dashboard$/,
    );
    await expect(
      page.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
  }
  await login(page, "customer");
  await expect(page).toHaveURL(/4063[/]$/);
  await page.goto("http://127.0.0.1:4064/admin");
  await expect(page).toHaveURL(/4063[/]login/);
});
test("signup, editing a name and signing back in keep the account label in sync", async ({ page }) => {
  const email = randomUUID() + "@fresh.example";
  const password = randomUUID();
  const header = page.locator(".accountlink");
  const fields = page.locator(".auth-fields");
  async function fillCredentials(pass: string) {
    await fields.getByLabel("Email address").fill(email);
    await fields.getByLabel("Password", { exact: true }).fill(pass);
  }
  await page.goto("/login?mode=signup");
  await fields.getByLabel("Display name").fill("  Nisha Shah  ");
  await fillCredentials(password);
  await fields.getByRole("button", { name: "Create your account" }).click();
  await expect(header).toHaveText("Nisha Shah");
  await header.click();
  await page.getByLabel("Display name").fill("Nisha Rai");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(header).toHaveText("Nisha Rai");
  await expect(page.getByRole("heading", { name: "Nisha Rai" })).toBeVisible();
  await page.reload();
  await expect(header).toHaveText("Nisha Rai");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(header).toHaveText("Sign in");
  await header.click();
  await fields.getByRole("link", { name: "Create account" }).click();
  await expect(fields.getByLabel("Display name")).toBeVisible();
  await fillCredentials(password);
  await fields.getByRole("button", { name: "Create your account" }).click();
  await expect(fields.getByRole("alert")).toContainText("already exists");
  await fields.getByRole("link", { name: "Sign in" }).click();
  await expect(fields.getByLabel("Display name")).toHaveCount(0);
  await fillCredentials("incorrect-password");
  await fields.getByRole("button", { name: "Sign in" }).click();
  await expect(fields.getByRole("alert")).toContainText("incorrect");
  await fillCredentials(password);
  await fields.getByRole("button", { name: "Sign in" }).click();
  await expect(header).toHaveText("Nisha Rai");
});
test("email-only signup keeps the account visible if the basket is temporarily unavailable", async ({ page }) => {
  const handle = "guest-" + randomUUID();
  await page.goto("/login?mode=signup");
  await page.route("**/api/v1/basket", route => route.fulfill({ status: 503 }));
  await page.getByLabel("Email address").fill(handle + "@fresh.example");
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await page.getByRole("button", { name: "Create your account" }).click();
  await expect(page.locator(".accountlink")).toHaveText(handle);
  await expect(page.getByRole("status")).toContainText("reload your basket");
  await page.unroute("**/api/v1/basket");
  await page.reload();
  await expect(page.locator(".accountlink")).toHaveText(handle);
});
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
  await expect(
    page.getByRole("progressbar", { name: "Free delivery progress" }),
  ).toHaveAttribute("max", "79840");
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
  await page.getByLabel("Postcode", { exact: true }).fill("30802");
  const delivery = page.getByRole("combobox", { name: "Delivery slot" });
  await expect(delivery).toBeEnabled();
  await expect(delivery.locator("option:checked")).toContainText("9 AM");
  await expect(page.getByRole("button", { name: "Place order" })).toBeEnabled();
  if (process.env.CHECKOUT_PREVIEW)
    await page.screenshot({
      path: process.env.CHECKOUT_PREVIEW,
      fullPage: true,
    });
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByRole("heading", { name: "CONFIRMED" })).toBeVisible();
  await expect(page.getByText("12 Test Market Street, 30802")).toBeVisible();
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
    // Wait for the staff session to finish rotating before navigating again.
    await expect(
      dp.getByRole("heading", { name: "Delivery partner", exact: true }),
    ).toBeVisible();
    await expect(
      dp.getByRole("button", { name: "Confirm pickup" }),
    ).toHaveCount(0);
    await dp.getByRole("button", { name: "Respond to assignment" }).click();
    await expect(
      dp.getByRole("button", { name: "Confirm pickup" }),
    ).toBeVisible();
    await cp.goto("/track");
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
        ".leaflet-tile-loaded, #delivery-map p:has-text('tiles unavailable')",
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
    // Media negotiation can take longer than an ordinary UI assertion.
    await Promise.all(
      [cp, dp].map(async (participant) => {
        const remote = participant.locator("video").first();
        await expect
          .poll(() => remote.evaluate((v: HTMLVideoElement) => v.readyState), {
            timeout: 20000,
            message: "Remote video should receive a playable frame",
          })
          .toBeGreaterThanOrEqual(2);
      }),
    );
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

test("admin creates and replaces a product photo visible to shoppers", async ({
  page,
  browser,
  baseURL,
}) => {
  await login(page, "admin");
  await page.getByRole("button", { name: "Add product", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Products", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  const form = page.locator("form.catalog-form");
  await form.getByLabel("Product name").fill("Orchard photo sample");
  await form.getByLabel("SKU", { exact: true }).fill("SAMPLE-PHOTO");
  await form.getByLabel("Category", { exact: true }).fill("Fresh Fruits");
  await form.getByLabel("Description").fill("Crisp apples from the orchard");
  await form.getByLabel("Pack unit").fill("1 kg");
  await form.getByLabel("Selling price", { exact: false }).fill("125.50");
  await form
    .getByLabel("Product photo", { exact: true })
    .setInputFiles("frontend/public/images/apples.webp");
  await expect(form.getByAltText("Product photo preview")).toBeVisible();
  await form.getByLabel("Add opening stock").check();
  if (process.env.EDITOR_PREVIEW)
    await page.screenshot({ path: process.env.EDITOR_PREVIEW, fullPage: true });
  await form.getByLabel("Number of packs").fill("12");
  await form.getByLabel("Batch code").fill("orchard");
  await form
    .getByLabel("Batch expiry")
    .fill(new Date(Date.now() + 8640000000).toISOString().slice(0, 10));
  await form.getByRole("button", { name: "Create product" }).click();
  await expect(
    form.getByRole("heading", { name: "Edit product" }),
  ).toBeVisible();
  const shopper = await browser.newContext({ baseURL });
  try {
    const shop = await shopper.newPage();
    await shop.goto("/shop?q=Orchard%20photo%20sample");
    const card = shop
      .getByRole("article")
      .filter({ hasText: "Orchard photo sample" });
    const img = card.getByRole("img", { name: "Orchard photo sample" });
    await expect
      .poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth))
      .toBeGreaterThan(0);
    await expect(
      card.getByRole("button", { name: "Add", exact: true }),
    ).toBeEnabled();
    const first = await img.getAttribute("src");
    await form
      .getByLabel("Product photo", { exact: true })
      .setInputFiles("frontend/public/images/green-grapes.webp");
    await form.getByRole("button", { name: "Save product changes" }).click();
    await expect(form.getByAltText("Product photo preview")).toHaveAttribute(
      "src",
      /product-photos/,
    );
    await shop.goto("/product/orchard-photo-sample");
    const changed = shop
      .getByRole("img", { name: "Orchard photo sample", exact: true })
      .first();
    await expect(changed).not.toHaveAttribute("src", first!);
    await expect
      .poll(() => changed.evaluate((i: HTMLImageElement) => i.naturalWidth))
      .toBeGreaterThan(0);
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Archive SKU" }).click();
    await expect(form).toHaveCount(0);
    await page.getByRole("button", { name: "Archived products" }).click();
    await page
      .getByLabel("Choose product")
      .selectOption({ label: "Orchard photo sample · 1 kg · SAMPLE-PHOTO" });
    await form
      .getByLabel("Pack variant of")
      .selectOption({ label: "Organic Spinach" });
    await form.getByRole("button", { name: "Restore product" }).click();
    await expect(
      form.getByRole("button", { name: "Save product changes" }),
    ).toBeVisible();
    await form.getByLabel("Pack variant of").selectOption({ value: "" });
    await form.getByRole("button", { name: "Save product changes" }).click();
    await expect
      .poll(async () =>
        (
          await (await shop.request.get("/api/v1/products?q=Orchard")).json()
        ).data.some((p: any) => p.sku === "SAMPLE-PHOTO" && p.stock === 12),
      )
      .toBe(true);
  } finally {
    await shopper.close();
  }
});

test("narrow screens support banners, category shortcuts and clearing filters", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("/");
  await page.getByRole("button", { name: "Next banner" }).click();
  await expect(page.getByRole("link", { name: "Shop bakery" })).toBeVisible();
  await page.getByRole("button", { name: "Previous banner" }).click();
  await expect(
    page.getByRole("link", { name: "Shop the harvest" }),
  ).toBeVisible();
  const menu = page.locator(".category-menu");
  await menu.locator("summary").click();
  await page.keyboard.press("Escape");
  await expect(menu).not.toHaveAttribute("open");
  await menu.locator("summary").click();
  await menu.getByRole("link", { name: "Fresh Juices" }).click();
  await expect(
    page.getByRole("heading", { name: "Fresh Juices", exact: true }),
  ).toBeVisible();
  await expect(menu).not.toHaveAttribute("open");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByRole("article")).toHaveCount(16);
  const search = page.getByLabel("Search groceries");
  await search.fill("zxmissingproduct");
  await expect(page.getByRole("search")).toContainText("No matches");
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await page.getByRole("button", { name: "Switch color theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test("saved pack sizes survive reload and damaged guest data does not break sign-in", async ({
  page,
}) => {
  await page.goto("/product/gala-apples-250g");
  await page.getByRole("button", { name: "Save to wishlist" }).click();
  await page.goto("/wishlist");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("250 g");
  await page.reload();
  await expect(page.getByRole("article")).toContainText("250 g");
  await page.evaluate(() =>
    localStorage.setItem(
      "fresh-guest",
      JSON.stringify({ lines: null, saved: 42 }),
    ),
  );
  await login(page, "customer");
  await expect(page.locator(".accountlink")).toContainText("Market");
});

test("admin can find a specific new account and change its role once", async ({
  page,
  browser,
  baseURL,
}) => {
  const email = "role-" + randomUUID() + "@fresh.example";
  const password = randomUUID();
  const shopper = await browser.newContext({ baseURL });
  try {
    const p = await shopper.newPage();
    await p.goto("/login?mode=signup");
    await p.getByLabel("Email address").fill(email);
    await p.getByLabel("Password", { exact: true }).fill(password);
    await p.getByRole("button", { name: "Create your account" }).click();
    await expect(p).toHaveURL(/4063[/]$/);
    await login(page, "admin");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const panel = page.locator(".role-manager");
    await panel.getByLabel("Find an account").fill(email);
    await panel.getByRole("button", { name: "Find account" }).click();
    const account = panel.locator("select[name=id]");
    await expect(account.locator("option")).toHaveCount(2);
    await expect(
      panel.getByRole("button", { name: "Update role" }),
    ).toBeDisabled();
    await account.selectOption({ index: 1 });
    await panel.locator("select[name=role]").selectOption("warehouse");
    await panel.getByRole("button", { name: "Update role" }).click();
    await expect(panel).toContainText("· warehouse");
    await expect(
      panel.getByRole("button", { name: "Update role" }),
    ).toBeDisabled();
    await p.goto("/login");
    await p.getByLabel("Email address").fill(email);
    await p.getByLabel("Password", { exact: true }).fill(password);
    await p.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      p.getByRole("heading", { name: "Warehouse", exact: true }),
    ).toBeVisible();
  } finally {
    await shopper.close();
  }
});

test("checkout uses current addresses and waits for pending basket writes", async ({
  page,
}) => {
  await page.goto("/login?mode=signup");
  await page.getByLabel("Email address").fill(randomUUID() + "@fresh.example");
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await page.getByRole("button", { name: "Create your account" }).click();
  await expect(page).toHaveURL(/4063[/]$/);
  await page.locator(".accountlink").click();
  await page.getByLabel("Street address").fill("Market Road 42");
  await page.getByLabel("Postcode", { exact: true }).fill("30802");
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByLabel("Delete address")).toBeVisible();
  await page.getByRole("button", { name: /Delivering to/ }).click();
  await expect(page.getByLabel("Saved addresses")).toContainText(
    "Market Road 42",
  );
  await page.getByLabel("Close dialog").click();
  await page.getByLabel("Delete address").click();
  await expect(page.getByLabel("Delete address")).toHaveCount(0);
  await page.getByRole("link", { name: "Fresh Market", exact: true }).click();
  let release!: () => void;
  const allowSave = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/basket", async (route) => {
    if (route.request().method() === "PUT") await allowSave;
    await route.continue();
  });
  try {
    await page
      .getByRole("article")
      .first()
      .getByRole("button", { name: "Add", exact: true })
      .click();
    await page.getByRole("button", { name: /My basket/ }).click();
    await page.getByRole("link", { name: "Continue to checkout" }).click();
    await expect(page.getByLabel("Street address")).toHaveValue("");
    await page.getByLabel("Street address").fill("Another Road 21");
    await page.getByLabel("Postcode", { exact: true }).fill("30608");
    await expect(
      page.getByRole("combobox", { name: "Delivery slot" }),
    ).toBeEnabled();
    await expect(
      page.getByRole("button", { name: "Place order" }),
    ).toBeDisabled();
  } finally {
    release();
  }
  await expect(page.getByRole("button", { name: "Place order" })).toBeEnabled();
  await expect(page.locator(".checkout-totals")).toContainText("206.4");
});
