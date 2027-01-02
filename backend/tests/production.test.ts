import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import "dotenv/config";

const uri = new URL(
  process.env.MONGODB_URI || "mongodb://127.0.0.1:27018/?replicaSet=rs0",
);
const name = "fresh_release_" + randomBytes(8).toString("hex");
uri.pathname = "/" + name;
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
Object.assign(process.env, {
  NODE_ENV: "production",
  SINGLE_ORIGIN: "false",
  MONGODB_URI: uri.href,
  CLIENT_URL: "https://shop.fresh.test",
  STAFF_CLIENT_ORIGINS: "https://staff.fresh.test",
  CORS_ALLOWED_ORIGINS: "",
  JWT_ACCESS_SECRET: randomBytes(32).toString("hex"),
  BOOTSTRAP_ADMIN_EMAIL: "",
  BOOTSTRAP_ADMIN_PASSWORD: randomBytes(24).toString("hex"),
  BOOTSTRAP_CATALOG: fileURLToPath(
    new URL("../../docs/catalog.example.json", import.meta.url),
  ),
  BOOTSTRAP_DATABASE: name,
  INITIAL_CATALOG_CURRENCY: "NPR",
  ROUTING_API_URL: "",
  GEOCODING_API_URL: "",
  SMTP_HOST: "",
  RESEND_API_KEY: "",
  RAZORPAY_KEY_ID: "rzp_live_fixture",
  RAZORPAY_MODE: "off",
  RAZORPAY_KEY_SECRET: "fixture",
  RAZORPAY_WEBHOOK_SECRET: "fixture",
});

test("production accepts a named Atlas database and rejects invalid deployment settings", () => {
  execFileSync(process.execPath, [dist + "config.js"], {
    env: {
      ...process.env,
      PORT: "8080",
      MONGODB_URI: "mongodb+srv://user:pass@cluster.example.net/shop?retryWrites=true&w=majority",
    },
  });
  for (const invalid of [
    { SINGLE_ORIGIN: "true" },
    { SINGLE_ORIGIN: "true", STAFF_CLIENT_ORIGINS: "", CLIENT_URL: "" },
    { SINGLE_ORIGIN: "true", STAFF_CLIENT_ORIGINS: "", CORS_ALLOWED_ORIGINS: "https://other.test" },
    { PORT: "65536" },
    { MONGODB_URI: "mongodb+srv://cluster.example.net/?retryWrites=true" },
    { MONGODB_URI: "mongodb+srv://cluster.example.net" },
    { STAFF_CLIENT_ORIGINS: "" },
    { STAFF_CLIENT_ORIGINS: process.env.CLIENT_URL },
    { CLIENT_URL: "http://shop.fresh.test" },
    { GEOCODING_API_URL: "http://provider.test" },
  ])
    assert.throws(() =>
      execFileSync(process.execPath, [dist + "config.js"], {
        env: { ...process.env, ...invalid },
        stdio: "pipe",
      }),
    );
});

test("Render accepts only the configured Vercel origin for both portals", () => {
  const env = {
    ...process.env,
    SINGLE_ORIGIN: "true",
    CLIENT_URL: "https://demo.vercel.app",
    STAFF_CLIENT_ORIGINS: "",
  };
  const result = execFileSync(process.execPath, ["--input-type=module", "-e",
    'import {cfg, origins} from "./dist/config.js"; console.log(JSON.stringify([cfg.CLIENT_URL, origins]))',
  ], { env, encoding: "utf8" });
  assert.deepEqual(JSON.parse(result), [env.CLIENT_URL, [env.CLIENT_URL]]);
});

test("production payments require explicit live opt-in and matching credentials", async () => {
  const { gatewayMode, checkGatewayMode } = await import("../dist/orders.js");
  assert.equal(gatewayMode(), null);
  process.env.RAZORPAY_MODE = "test";
  assert.equal(gatewayMode(), null);
  process.env.RAZORPAY_MODE = "live";
  assert.equal(gatewayMode(), "live");
  assert.throws(() => checkGatewayMode({ gatewayMode: "test" }));
  assert.throws(() => checkGatewayMode({}));
  checkGatewayMode({ gatewayMode: "live" });
  process.env.RAZORPAY_WEBHOOK_SECRET = "";
  assert.equal(gatewayMode(), null);
});

test("HTTPS email transport sends only to the mock and rejects provider errors", async (t) => {
  const { sendMail, mailProvider } = await import("../dist/mail.js");
  assert.equal(mailProvider(), null);
  process.env.RESEND_API_KEY = "fixture";
  process.env.SMTP_FROM = "shop@fresh.test";
  let status = 200;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.resend.com/emails");
    assert.equal(JSON.parse(options.body).to, "user@fresh.test");
    return new Response("{}", { status });
  });
  await sendMail("user@fresh.test", "verify", "message");
  status = 403;
  await assert.rejects(sendMail("user@fresh.test", "verify", "message"));
  process.env.RESEND_API_KEY = "";
});

test("bootstrap preserves NPR, avoids duplicate stock and admin resets, and converts legacy prices only once", async () => {
  const { migrateMarket } = await import("../dist/nepal.js");
  const { Product, User, Batch, Coupon } = await import("../dist/models.js");
  await mongoose.connect(uri.href);
  try {
    await Product.collection.insertOne({
      sku: "EXISTING",
      slug: "existing",
      price: 10000,
      original: 12000,
    });
    await Coupon.collection.insertOne({ code: "EXISTING", minimum: 5000 });
    const run = () =>
      execFileSync(process.execPath, [dist + "bootstrap.js"], {
        stdio: "pipe",
      });
    run();
    const admin = await User.findOne({ role: "admin" }).select("+hash");
    assert.equal(admin.email, "admin@fresh.invalid");
    assert.equal(admin.verified, false);
    const hash = admin.hash;
    process.env.BOOTSTRAP_ADMIN_PASSWORD = randomBytes(24).toString("hex");
    run();
    assert.equal(await User.countDocuments(), 1);
    assert.equal(
      (await User.findOne({ role: "admin" }).select("+hash")).hash,
      hash,
    );
    const { initializePracticeCatalog } = await import("../dist/practiceCatalog.js");
    await initializePracticeCatalog(name);
    assert.equal(await Product.countDocuments(), 2);
    assert.equal(await Batch.countDocuments(), 1);
    assert.equal((await Product.findOne({ sku: "EXISTING" })).price, 10000);
    assert.equal((await Coupon.findOne()).minimum, 5000);
    await mongoose.connection
      .collection("market_migrations")
      .deleteOne({ version: "kathmandu-npr-v1" });
    process.env.INITIAL_CATALOG_CURRENCY = "INR";
    await migrateMarket();
    await migrateMarket();
    assert.equal((await Product.findOne({ sku: "EXISTING" })).price, 16000);
    assert.equal((await Coupon.findOne()).minimum, 8000);
  } finally {
    if (mongoose.connection.name === name)
      await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test("practice setup populates only empty inventory once and preserves edits", async () => {
  const { initializePracticeCatalog } = await import("../dist/practiceCatalog.js");
  const { migrateMarket } = await import("../dist/nepal.js");
  const { Product, User, Banner, Batch, Order } = await import("../dist/models.js");
  const testName = name + "_practice";
  const db = new URL(uri.href);
  db.pathname = "/" + testName;
  await mongoose.connect(db.href);
  try {
    await migrateMarket();
    await Promise.all([Product.init(), Batch.init(), Banner.init()]);
    await assert.rejects(initializePracticeCatalog("wrong-db"), /confirmation/);
    await initializePracticeCatalog(testName);
    assert.equal(await Product.countDocuments({ parent: null }), 64);
    assert.equal(await Product.countDocuments({ parent: { $ne: null } }), 32);
    assert.equal(await Banner.countDocuments(), 3);
    assert.equal(await Batch.countDocuments(), 96);
    assert.equal(await User.countDocuments(), 0);
    assert.equal(await Order.countDocuments(), 0);
    const apple = await Product.findOne({ sku: "FS-0001" });
    assert.equal(await Product.countDocuments({ parent: apple._id }), 1);
    await Batch.updateOne({ product: apple._id }, { qty: 2 });
    await Banner.updateOne({ position: 0 }, { "copy.0": "Custom" });
    await initializePracticeCatalog(testName);
    assert.equal((await Batch.findOne({ product: apple._id })).qty, 2);
    assert.equal((await Banner.findOne({ position: 0 })).copy[0], "Custom");
    assert.equal(await Product.countDocuments(), 96);
  } finally {
    if (mongoose.connection.name === testName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
