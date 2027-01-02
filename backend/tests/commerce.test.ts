import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { io } from "socket.io-client";
import "dotenv/config";
const dist = fileURLToPath(new URL("../dist/", import.meta.url)),
  port = Number(process.env.TEST_PORT || 4059);
const base = "http://127.0.0.1:" + port;
const name = "fresh_test_" + randomBytes(8).toString("hex");
const uri = new URL(
  process.env.MONGODB_URI || "mongodb://127.0.0.1:27018/?replicaSet=rs0",
);
uri.pathname = "/" + name;
const secret = randomBytes(32).toString("hex");
const env = {
  ...process.env,
  NODE_ENV: "test",
  MONGODB_URI: uri.href,
  JWT_ACCESS_SECRET: secret,
  PORT: String(port),
  REDIS_URL: "",
  SMTP_HOST: "",
  RESEND_API_KEY: "",
  RAZORPAY_WEBHOOK_SECRET: secret,
  RAZORPAY_MODE: "test",
  RAZORPAY_KEY_ID: "rzp_test_fixture",
  RAZORPAY_KEY_SECRET: secret,
};
let dir, server, db, credentials;
const auths = {};
const sockets = [];
test("admin catalog CRUD, inventory adjustment and archival", async () => {
  const t = auths.admin.access;
  const fields = {
    name: "Test pears",
    slug: "test-pears",
    sku: "TEST-PEAR",
    category: "Fresh Fruits",
    unit: "1 kg",
    price: 15000,
    original: 18000,
    image: "",
    description: "Test catalog item",
    organic: false,
    featured: false,
  };
  assert.equal(
    (await request("POST", "/products", auths.customer.access, fields)).status,
    403,
  );
  const p = await ok("POST", "/products", t, fields);
  await ok("PATCH", "/products/" + p._id, t, { price: 14000 });
  await ok("POST", "/inventory", auths.warehouse.access, {
    product: p._id,
    code: "new",
    expires: new Date(Date.now() + 864000000).toISOString(),
    delta: 9,
  });
  const product = await ok("GET", "/products/test-pears");
  assert.equal(product.stock, 9);
  assert.equal(product.price, 14000);
  await ok("DELETE", "/products/" + p._id, t);
  assert.equal((await request("GET", "/products/test-pears")).status, 404);
});
test("ticket assignment, escalation and resolution restrict conversation membership", async () => {
  const customer = auths.customer.access,
    support = auths.support.access;
  const t = await ok("POST", "/tickets", customer, {
    subject: "Order help",
    body: "Please check the delivery slot",
  });
  const room = "ticket:" + t._id;
  assert.equal(
    (await request("GET", "/conversations/" + room + "/messages", support))
      .status,
    403,
  );
  await ok("PATCH", "/tickets/" + t._id, support, {
    status: "OPEN",
    priority: "urgent",
    note: "Private operations note",
  });
  assert.deepEqual(
    await ok("GET", "/conversations/" + room + "/messages", support),
    [],
  );
  assert.equal((await ok("GET", "/tickets", customer))[0].notes, undefined);
  await ok("PATCH", "/tickets/" + t._id, support, { status: "RESOLVED" });
  assert.equal(
    (await request("GET", "/conversations/" + room + "/messages", customer))
      .status,
    403,
  );
});
async function request(method, url, token, body, extra = {}) {
  const r = await fetch(base + "/api/v1" + url, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Fresh-Request": "1",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...extra,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const txt = await r.text();
  let json;
  try {
    json = JSON.parse(txt);
  } catch {
    json = txt;
  }
  return {
    status: r.status,
    data: json?.data,
    body: json,
    cookie: r.headers.get("set-cookie")?.split(";")[0],
  };
}
async function ok(method, url, token, body) {
  const r = await request(method, url, token, body);
  assert.ok(r.status < 300, JSON.stringify([method, url, r.status, r.body]));
  return r.data;
}
async function start() {
  server = spawn(process.execPath, [path.join(dist, "server.js")], {
    cwd: dir,
    env,
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 300; i++) {
    try {
      if ((await fetch(base + "/ready")).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("API startup timed out");
}
async function stop() {
  if (server && server.exitCode === null) {
    const done = new Promise((r) => server.once("exit", r));
    server.kill();
    await done;
  }
}
before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "fresh-test-"));
  execFileSync(process.execPath, [path.join(dist, "seed.js")], {
    env,
    cwd: dir,
  });
  credentials = await readFile(path.join(dir, ".local/accounts.txt"), "utf8");
  db = await mongoose.createConnection(uri.href).asPromise();
  await start();
  for (const l of credentials.trim().split(/\r?\n/)) {
    const [email, password] = l.split(" ");
    auths[email.split("@")[0]] = await ok("POST", "/auth/login", null, {
      email,
      password,
    });
  }
});
after(async () => {
  for (const s of sockets) s.disconnect();
  await stop();
  if (db) {
    assert.equal(db.name, name);
    await db.dropDatabase();
    await db.close();
  }
  if (dir) await rm(dir, { recursive: true, force: true });
});
let product, address, slot, order, other, deliveryCode;
test("public catalog has 64 seeded items, search filters and RBAC are enforced", async () => {
  const all = await ok("GET", "/products?limit=100");
  assert.equal(all.length, 64);
  product = all[0];
  const filtered = await ok("GET", "/products?q=apple&category=Fresh%20Fruits");
  assert.equal(filtered.length, 1);
  assert.equal((await request("GET", "/orders")).status, 401);
  assert.equal(
    (await request("GET", "/staff", auths.customer.access)).status,
    403,
  );
});
test("registration creates customers, rotates sessions, rejects reused refresh cookies", async () => {
  const r = await request("POST", "/auth/register", null, {
    email: "new@fresh.example",
    password: secret,
    role: "admin",
  });
  assert.equal(r.status, 201);
  other = r.data;
  assert.equal(other.user.role, "customer");
  assert.equal(other.user.verified, false);
  assert.equal(other.user.name, "new");
  const headers = { Cookie: r.cookie, Origin: "http://localhost:5173" };
  assert.equal(
    (await request("POST", "/auth/refresh", null, {}, headers)).status,
    200,
  );
  assert.equal(
    (await request("POST", "/auth/refresh", null, {}, headers)).status,
    401,
  );
  assert.equal(
    (
      await request(
        "POST",
        "/auth/refresh",
        null,
        {},
        { ...headers, Origin: "https://invalid.example" },
      )
    ).status,
    403,
  );
});
test("display names survive login, including legacy accounts and profile updates", async () => {
  const login = { email: "sunita@fresh.example", password: secret };
  const registered = await ok("POST", "/auth/register", null, { ...login, name: "  Sunita Shah  " });
  assert.equal(registered.user.name, "Sunita Shah");
  assert.equal((await ok("POST", "/auth/login", null, login)).user.name, "Sunita Shah");
  await db.collection("users").updateOne({ email: login.email }, { $set: { name: "Shopper" } });
  const legacy = await ok("POST", "/auth/login", null, login);
  assert.equal(legacy.user.name, "sunita");
  assert.equal((await request("PATCH", "/me", legacy.access, { name: "    " })).status, 422);
  assert.equal((await ok("PATCH", "/me", legacy.access, { name: " Sunita S " })).name, "Sunita S");
  assert.equal((await ok("POST", "/auth/login", null, login)).user.name, "Sunita S");
});
test("delivery dates roll over at Nepal midnight, including New Year", async () => {
  const { marketSchedule } = await import("../dist/deliverySlots.js");
  const before = marketSchedule(new Date("2026-12-31T18:14:59Z"));
  const after = marketSchedule(new Date("2026-12-31T18:15:00Z"));
  assert.equal(before[0].start.toISOString(), "2027-01-01T03:15:00.000Z");
  assert.equal(after[0].start.toISOString(), "2027-01-02T03:15:00.000Z");
});
test("expired market calendar renews without duplicating slots or reopening full days", async () => {
  const slots = db.collection("deliveryslots");
  await slots.updateMany({ store: "market" }, [
    { $set: { start: { $subtract: ["$start", 14 * 86400000] } } },
  ]);
  assert.equal(await slots.countDocuments({ start: { $gt: new Date() } }), 0);
  const calendars = await Promise.all(
    Array.from({ length: 4 }, () => ok("GET", "/slots")),
  );
  const [upcoming] = calendars;
  assert.equal(upcoming.length, 7);
  for (const calendar of calendars) assert.deepEqual(calendar, upcoming);
  assert.ok(
    upcoming.every(
      (row) =>
        row.store === "market" &&
        row.capacity === 40 &&
        row.start.endsWith("T03:15:00.000Z"),
    ),
  );
  const [first, second] = upcoming;
  const fullId = new mongoose.Types.ObjectId(first._id);
  await slots.updateOne({ _id: fullId }, { $set: { capacity: 0 } });
  await slots.updateOne(
    { _id: new mongoose.Types.ObjectId(second._id) },
    { $set: { capacity: 12, label: "Custom window" } },
  );
  const refreshed = await ok("GET", "/slots");
  assert.equal(refreshed.length, 6);
  assert.equal(refreshed[0]._id, second._id);
  assert.equal(refreshed[0].label, "Custom window");
  assert.equal(refreshed[0].capacity, 12);
  assert.equal((await slots.findOne({ _id: fullId })).capacity, 0);
  assert.equal(await slots.countDocuments({ store: "market" }), 14);
});
test("checkout validates coupon, commits one stock reservation and survives concurrent retries", async () => {
  const t = auths.customer.access;
  const newAddress = {
    label: "Home",
    line: "Test address 12",
    postcode: "3060801",
  };
  [slot] = await ok("GET", "/slots");
  await ok("PUT", "/basket", t, { lines: [{ product: product._id, qty: 3 }] });
  const input = {
    address: newAddress,
    slot: slot._id,
    method: "COD",
    key: randomUUID(),
    coupon: "INVALID",
    phone: "9800000000",
  };
  assert.equal((await request("POST", "/orders", t, input)).status, 422);
  assert.equal((await ok("GET", "/addresses", t)).length, 0);
  input.coupon = "FRESH10";
  const quote = await ok("POST", "/quote", t, {coupon:input.coupon,slot:slot._id});
  const expected = {lines:[{product:product._id,qty:3}],total:quote.total};
  for (const changed of [
    {...expected, total: quote.total + 100},
    {...expected, lines:[{product:product._id,qty:2}]},
  ]) {
    const rejected = await request("POST","/orders",t,{...input,expected:changed});
    assert.equal(rejected.status,409);
    assert.equal((await ok("GET","/addresses",t)).length,0);
    assert.equal((await ok("GET","/products/"+product.slug)).stock,product.stock);
    assert.equal((await ok("GET","/slots")).find(s=>s._id===slot._id).capacity,slot.capacity);
  }
  input.expected = expected;
  const [a, b] = await Promise.all([
    ok("POST", "/orders", t, input),
    ok("POST", "/orders", t, input),
  ]);
  assert.equal(a._id, b._id);
  const savedAddresses = await ok("GET", "/addresses", t);
  assert.equal(savedAddresses.length, 1);
  [address] = savedAddresses;
  order = a;
  assert.equal(order.discount, Math.floor((product.price * 3) / 10));
  assert.equal(
    (await ok("GET", "/products/" + product.slug)).stock,
    product.stock - 3,
  );
  assert.equal(
    (await request("GET", "/orders/" + a._id, other.access)).status,
    404,
  );
});
test("two customers competing for the last pack cannot oversell; cancellation releases stock", async () => {
  const p = (await ok("GET", "/products?q=Papaya"))[0];
  await db
    .collection("inventorybatches")
    .updateMany(
      { product: new mongoose.Types.ObjectId(p._id) },
      { $set: { qty: 1 } },
    );
  const a2 = await ok("POST", "/addresses", other.access, {
    label: "Home",
    line: "Test address 34",
    postcode: "3060801",
  });
  const buyers = [
    [auths.customer.access, address],
    [other.access, a2],
  ];
  await Promise.all(
    buyers.map(([t]) =>
      ok("PUT", "/basket", t, { lines: [{ product: p._id, qty: 1 }] }),
    ),
  );
  const responses = await Promise.all(
    buyers.map(([t, a]) =>
      request("POST", "/orders", t, {
        address: a._id,
        slot: slot._id,
        key: randomUUID(),
        method: "COD",
      }),
    ),
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409]);
  const i = responses.findIndex((r) => r.status === 201);
  await ok(
    "POST",
    "/orders/" + responses[i].data._id + "/status",
    buyers[i][0],
    { status: "CANCELLED" },
  );
  assert.equal((await ok("GET", "/products/" + p.slug)).stock, 1);
});
test("warehouse packs; assigned delivery partner picks up; tracking denies unrelated customer", async () => {
  const route = "/orders/" + order._id + "/status";
  assert.equal(
    (
      await request("POST", route, auths.customer.access, {
        status: "PREPARING",
      })
    ).status,
    409,
  );
  for (const status of ["PREPARING", "PACKED"])
    await ok("POST", route, auths.warehouse.access, { status });
  await ok("POST", route, auths.admin.access, {
    status: "PARTNER_ASSIGNED",
    partner: auths.delivery.user.id,
  });
  const second = await ok(
    "POST",
    "/admin/delivery-partners",
    auths.admin.access,
    {
      name: "Test Courier",
      email: "second-courier@fresh.example",
      password: randomBytes(20).toString("hex"),
    },
  );
  await ok("PATCH", "/admin/people/" + second.id, auths.admin.access, {
    online: true,
  });
  assert.equal((await request("PATCH", "/staff/" + auths.delivery.user.id, auths.admin.access, {role:"customer"})).status,409);
  const staffId = auths.support.user.id;
  await ok("PATCH", "/staff/" + staffId, auths.admin.access, {
    role: "dispatch",
  });
  assert.equal((await request("GET", "/orders", auths.support.access)).status,401);
  const [email, password] = credentials.trim().split(/\r?\n/).find(line=>line.startsWith("support@")).split(" ");
  auths.support = await ok("POST", "/auth/login", null, {email, password});
  assert.equal(auths.support.user.role, "dispatch");
  assert.equal(
    (await request("GET", "/admin/orders", auths.support.access)).status,
    403,
  );
  await ok("POST", route, auths.support.access, {
    status: "PARTNER_ASSIGNED",
    partner: second.id,
    expectedPartner: auths.delivery.user.id,
  });
  assert.equal(
    (
      await request("POST", route, auths.admin.access, {
        status: "PARTNER_ASSIGNED",
        partner: auths.delivery.user.id,
        expectedPartner: null,
      })
    ).status,
    409,
  );
  await ok("POST", route, auths.admin.access, {
    status: "PARTNER_ASSIGNED",
    partner: auths.delivery.user.id,
    expectedPartner: second.id,
  });
  await ok("PATCH", "/staff/" + staffId, auths.admin.access, {
    role: "support",
  });
  auths.support = await ok("POST", "/auth/login", null, {email, password});
  assert.equal(
    (
      await request("POST", route, auths.delivery.access, {
        status: "PICKED_UP",
      })
    ).status,
    409,
  );
  await ok(
    "POST",
    "/orders/" + order._id + "/assignment",
    auths.delivery.access,
    { accept: true },
  );
  assert.equal(
    (
      await request(
        "POST",
        "/orders/" + order._id + "/assignment",
        auths.delivery.access,
        { accept: false },
      )
    ).status,
    409,
  );
  await ok("POST", route, auths.delivery.access, { status: "PICKED_UP" });
  await ok("POST", route, auths.delivery.access, {
    status: "OUT_FOR_DELIVERY",
  });
  deliveryCode = (
    await ok("GET", "/orders/" + order._id, auths.customer.access)
  ).deliveryCode;
  assert.match(deliveryCode, /^\d{6}$/);
  assert.equal(
    (await request("GET", "/tracking/" + order._id, other.access)).status,
    403,
  );
});
async function connect(t) {
  const s = io(base, {
    auth: { access: t },
    transports: ["websocket"],
    forceNew: true,
  });
  sockets.push(s);
  await new Promise((resolve, reject) => {
    s.once("connect", resolve);
    s.once("connect_error", reject);
  });
  return s;
}
const emit = (s, e, v) => s.timeout(4000).emitWithAck(e, v);
test("separate accounts exchange persistent messages, location and authorized call signaling", async () => {
  const c = await connect(auths.customer.access),
    d = await connect(auths.delivery.access),
    outsider = await connect(other.access);
  const room = "order:" + order._id;
  const v = { room, clientId: randomUUID(), text: "Arriving at the gate" };
  assert.equal((await emit(outsider, "message:send", v)).ok, false);
  const received = new Promise((resolve) => c.once("message:new", resolve));
  const m = await emit(d, "message:send", v);
  assert.equal((await received)._id, m.data._id);
  assert.equal((await emit(d, "message:send", v)).data._id, m.data._id);
  assert.equal(
    (
      await ok(
        "GET",
        "/conversations/" + room + "/messages",
        auths.customer.access,
      )
    ).length,
    1,
  );
  const location = {
    order: order._id,
    lat: 27.7172,
    lng: 85.324,
    accuracy: 10,
    at: Date.now(),
    simulated: true,
  };
  assert.equal((await emit(outsider, "tracking:update", location)).ok, false);
  assert.equal(
    (await emit(outsider, "tracking:subscribe", { deliveryId: order._id })).ok,
    false,
  );
  assert.equal(
    (await emit(c, "tracking:subscribe", { deliveryId: order._id })).ok,
    true,
  );
  const privateUpdate = new Promise((resolve) =>
    c.once("delivery:location:received", resolve),
  );
  const moved = new Promise((resolve) => c.once("tracking:point", resolve));
  assert.equal((await emit(d, "tracking:update", location)).ok, true);
  assert.deepEqual((await moved).point.coordinates, [85.324, 27.7172]);
  assert.equal((await privateUpdate).order, order._id);
  assert.equal((await emit(d, "tracking:update", location)).ok, true);
  assert.equal(
    await db
      .collection("deliverylocationhistories")
      .countDocuments({ order: new mongoose.Types.ObjectId(order._id) }),
    1,
  );
  const delayed = await emit(d, "delivery:location:update", {
    deliveryId: order._id,
    latitude: 27.71,
    longitude: 85.32,
    accuracy: 8,
    timestamp: location.at - 100,
  });
  assert.equal(delayed.ok, true);
  assert.deepEqual(
    (await ok("GET", "/tracking/" + order._id, auths.customer.access)).point
      .coordinates,
    [85.324, 27.7172],
  );
  const reconnected = await connect(auths.customer.access);
  assert.equal(
    (await emit(reconnected, "tracking:subscribe", { deliveryId: order._id }))
      .ok,
    true,
  );
  assert.equal(
    (await emit(reconnected, "tracking:unsubscribe", { deliveryId: order._id }))
      .ok,
    true,
  );
  reconnected.disconnect();
  const call = await emit(d, "call:invite", { room, video: false });
  assert.ok(call.ok);
  assert.equal(
    (await emit(outsider, "call:accept", { id: call.data._id })).ok,
    false,
  );
  assert.ok((await emit(c, "call:accept", { id: call.data._id })).ok);
  assert.ok(
    (
      await emit(d, "webrtc:offer", {
        id: call.data._id,
        payload: { type: "offer", sdp: "test signaling" },
      })
    ).ok,
  );
  await emit(c, "call:end", { id: call.data._id });
  const path = "/conversations/" + room + "/block";
  await ok("POST", path, auths.customer.access);
  assert.equal((await ok("GET", path, auths.customer.access)).mine, true);
  assert.equal(
    (await request("DELETE", path, auths.delivery.access)).status,
    403,
  );
  assert.equal((await emit(d, "message:send", v)).ok, false);
  await ok("DELETE", path, auths.customer.access);
  const reconnectCall = await emit(d, "call:invite", { room, video: false });
  assert.ok(reconnectCall.ok);
  assert.ok((await emit(c, "call:accept", { id: reconnectCall.data._id })).ok);
  const ended = new Promise((resolve) => d.once("call:end", resolve));
  c.disconnect();
  assert.equal((await ended).id, reconnectCall.data._id);
  const retry = await emit(d, "call:invite", { room, video: false });
  assert.ok(retry.ok);
  await emit(d, "call:end", { id: retry.data._id });
});
test("delivery OTP, generated invoice, notifications, refunds, real analytics and restart persistence", async () => {
  const route = "/orders/" + order._id + "/status";
  assert.equal(
    (
      await request("POST", route, auths.delivery.access, {
        status: "DELIVERED",
        code: deliveryCode === "000000" ? "111111" : "000000",
      })
    ).status,
    422,
  );
  const renew = "/orders/" + order._id + "/delivery-code";
  assert.equal(
    (await request("POST", renew, auths.customer.access)).status,
    409,
  );
  for (let attempt = 1; attempt < 5; attempt++)
    assert.equal(
      (
        await request("POST", route, auths.delivery.access, {
          status: "DELIVERED",
          code: deliveryCode === "000000" ? "111111" : "000000",
        })
      ).status,
      422,
    );
  assert.equal(
    (await ok("GET", "/orders/" + order._id, auths.customer.access))
      .deliveryCode,
    undefined,
  );
  assert.equal(
    (await request("POST", renew, auths.delivery.access)).status,
    403,
  );
  assert.equal((await request("POST", renew, other.access)).status, 404);
  await ok("POST", renew, auths.customer.access);
  const previous = deliveryCode;
  deliveryCode = (
    await ok("GET", "/orders/" + order._id, auths.customer.access)
  ).deliveryCode;
  assert.notEqual(deliveryCode, previous);
  assert.equal(
    (
      await request("POST", route, auths.delivery.access, {
        status: "DELIVERED",
        code: previous,
      })
    ).status,
    422,
  );
  await ok("POST", route, auths.delivery.access, {
    status: "DELIVERED",
    code: deliveryCode,
  });
  assert.equal(
    (await request("GET", "/tracking/" + order._id, auths.customer.access))
      .status,
    403,
  );
  assert.ok(
    (
      await request(
        "GET",
        "/orders/" + order._id + "/invoice",
        auths.customer.access,
      )
    ).body.includes("Gala Apples"),
  );
  assert.ok((await ok("GET", "/notifications", auths.customer.access)).length);
  assert.equal(
    (await ok("GET", "/analytics", auths.admin.access)).revenue,
    order.total,
  );
  await ok("POST", "/refunds", auths.customer.access, {
    order: order._id,
    reason: "Damaged item",
  });
  sockets.forEach((s) => s.disconnect());
  await stop();
  await start();
  assert.equal(
    (await ok("GET", "/orders/" + order._id, auths.customer.access)).status,
    "DELIVERED",
  );
});
test("approved substitution moves stock atomically, respects customer ownership and preserves purchase snapshot", async () => {
  const customer = auths.customer.access,
    warehouse = auths.warehouse.access;
  const a = (await ok("GET", "/products?q=Papaya"))[0],
    b = (await ok("GET", "/products?q=Apple%20Juice"))[0];
  const alt = await ok("POST", "/products", auths.admin.access, {
    name: "Replacement papaya",
    slug: "replacement-papaya",
    sku: "SUB-PAPAYA",
    unit: a.unit,
    price: a.price,
    original: a.original,
    category: a.category,
    image: "",
    organic: false,
    featured: false,
    description: "Test substitution",
  });
  await ok("POST", "/inventory", warehouse, {
    product: alt._id,
    code: "replacement",
    delta: 2,
    expires: new Date(Date.now() + 8640000000).toISOString(),
  });
  await ok("PUT", "/basket", customer, { lines: [{ product: a._id, qty: 1 }] });
  const o = await ok("POST", "/orders", customer, {
    address: address._id,
    slot: slot._id,
    key: randomUUID(),
    method: "COD",
    substitution: "Contact me",
  });
  await ok("POST", "/orders/" + o._id + "/status", warehouse, {
    status: "PREPARING",
  });
  await ok("POST", "/orders/" + o._id + "/substitutions", warehouse, {
    original: a._id,
    alternative: alt._id,
  });
  const [r] = await ok("GET", "/orders/" + o._id + "/substitutions", customer);
  assert.equal(
    (
      await request("POST", "/orders/" + o._id + "/status", warehouse, {
        status: "PACKED",
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await request("PATCH", "/substitutions/" + r._id, other.access, {
        accept: true,
      })
    ).status,
    404,
  );
  await ok("PATCH", "/substitutions/" + r._id, customer, { accept: true });
  assert.equal((await ok("GET", "/products/" + alt.slug)).stock, 1);
  assert.equal((await ok("GET", "/products/" + a.slug)).stock, a.stock);
  assert.equal(
    (await ok("GET", "/orders/" + o._id, customer)).items[0].product,
    a._id,
  );
  await ok("POST", "/orders/" + o._id + "/status", warehouse, {
    status: "PACKED",
  });
  await ok("POST", "/orders/" + o._id + "/auto-assign", auths.admin.access);
  assert.equal(
    (await ok("GET", "/orders/" + o._id, customer)).partner,
    auths.delivery.user.id,
  );
  await ok("POST", "/wastage", warehouse, {
    product: b._id,
    code: "opening",
    qty: 1,
    reason: "Damaged",
  });
  assert.equal((await ok("GET", "/products/" + b.slug)).stock, b.stock - 1);
  const fleet = await ok("GET", "/active-deliveries", auths.warehouse.access);
  assert.ok(fleet.some((delivery) => delivery.id === o._id));
  assert.ok(fleet.every((delivery) => delivery.address === undefined));
  assert.equal(
    (await request("GET", "/active-deliveries", customer)).status,
    403,
  );
  const mix = await ok("GET", "/sales-mix", auths.admin.access);
  assert.ok(mix.departments.some((department) => department.gross > 0));
  assert.ok(mix.products.some((product) => product.units > 0));
});
test("webhook rejects invalid signatures and deduplicates signed payment confirmations", async () => {
  const payload = {
    event: "payment.captured",
    payload: {
      payment: {
        entity: {
          order_id: "order_fixture",
          id: "pay_fixture",
          status: "captured",
          currency: "NPR",
          amount: order.total,
        },
      },
    },
  };
  const sig = createHmac("sha256", secret)
    .update(JSON.stringify(payload))
    .digest("hex");
  await db.collection("orders").updateOne(
    { _id: new mongoose.Types.ObjectId(order._id) },
    {
      $set: {
        paid: false,
        gatewayId: "order_fixture",
        status: "PENDING_PAYMENT",
        method: "RAZORPAY",
      },
    },
  );
  assert.equal(
    (
      await request("POST", "/payments/webhook", null, payload, {
        "x-razorpay-signature": "bad",
      })
    ).status,
    400,
  );
  for (let i = 0; i < 2; i++)
    assert.equal(
      (
        await request("POST", "/payments/webhook", null, payload, {
          "x-razorpay-signature": sig,
        })
      ).status,
      204,
    );
  assert.equal(await db.collection("paymentevents").countDocuments(), 1);
});
test("admin reports, order search and contact disclosure respect role and audit boundaries", async () => {
  const t = auths.admin.access;
  assert.equal(
    (await request("GET", "/admin/dashboard", auths.customer.access)).status,
    403,
  );
  const contacts = "/admin/customers/" + auths.customer.user.id + "/contact";
  assert.equal(
    (
      await request("POST", contacts, auths.customer.access, {
        reason: "Address check",
      })
    ).status,
    403,
  );
  assert.equal(
    (await request("POST", contacts, t, { reason: "" })).status,
    422,
  );
  const customerContact = await ok("POST", contacts, t, {
    reason: "Confirm saved address",
  });
  assert.equal(customerContact.email, auths.customer.user.email);
  assert.ok(
    await db.collection("auditlogs").findOne({
      target: auths.customer.user.id,
      action: /Customer contact viewed/,
    }),
  );
  const dashboard = await ok("GET", "/admin/dashboard", t);
  assert.equal(
    dashboard.metrics.orders,
    await db.collection("orders").countDocuments(),
  );
  const found = await ok("GET", "/admin/orders?page=1", t);
  assert.ok(found.total > 0);
  const id = found.rows[0]._id;
  assert.equal((await ok("GET", "/admin/orders?q=" + id, t)).total, 1);
  const detail = await ok("GET", "/admin/orders/" + id, t);
  assert.ok(detail.products.length);
  assert.ok(!detail.email || detail.email.includes("***"));
  const snapshot = await ok("GET", "/admin/orders/" + order._id, t);
  assert.ok(snapshot.phone.endsWith("000"));
  assert.notEqual(snapshot.phone, "9800000000");
  const revealed = await ok(
    "POST",
    "/admin/orders/" + order._id + "/contact",
    t,
    { reason: "Coordinate delivery" },
  );
  assert.equal(revealed.phone, "9800000000");
  assert.equal(
    (
      await request(
        "POST",
        "/admin/orders/" + id + "/contact",
        auths.warehouse.access,
        { reason: "Delivery follow-up" },
      )
    ).status,
    403,
  );
  await ok("POST", "/admin/orders/" + id + "/contact", t, {
    reason: "Delivery follow-up",
  });
  assert.ok(
    await db
      .collection("auditlogs")
      .findOne({ target: id, action: /contact viewed/ }),
  );
  assert.match(
    (await request("GET", "/admin/reports?format=csv", t)).body,
    /order_id,date/,
  );
  assert.match(
    (await request("GET", "/admin/reports?format=pdf", t)).body,
    /^%PDF/,
  );
  assert.equal(
    (await request("GET", "/admin/orders?from=2025-02-31", t)).status,
    422,
  );
});
test("serviceability selects the nearest store serving the confirmed postcode", async () => {
  await db.collection("stores").insertOne({
    code: "fixture-east",
    name: "Fixture East",
    postcodes: ["3060801"],
    point: { type: "Point", coordinates: [85.35, 27.72] },
  });
  const store = await ok("POST", "/geo/service", auths.customer.access, {
    postcode: "3060801",
    point: { lat: 27.72, lng: 85.35001 },
  });
  assert.equal(store.code, "fixture-east");
  assert.equal(
    await ok("POST", "/geo/service", auths.customer.access, {
      postcode: "99999",
    }),
    null,
  );
});

test("catalog photo creation, editing and rejection are atomic", async () => {
  const photo = await readFile(
    fileURLToPath(
      new URL("../../frontend/public/images/apples.webp", import.meta.url),
    ),
  );
  const fields = {
    name: "Photo test apples",
    slug: "photo-test-apples",
    sku: "PHOTO-TEST",
    description: "Crisp apples",
    category: "Fresh Fruits",
    unit: "1 kg",
    price: 12345,
    original: 13000,
    image: "",
    organic: false,
    featured: false,
  };
  async function send(method, route, body, bytes, token = auths.admin.access) {
    const form = new FormData();
    form.append("product", JSON.stringify(body));
    if (bytes)
      form.append(
        "image",
        new Blob([bytes], { type: "image/webp" }),
        "sample.webp",
      );
    return fetch(base + "/api/v1" + route, {
      method,
      headers: { "X-Fresh-Request": "1", Authorization: "Bearer " + token },
      body: form,
    });
  }
  const count = () => db.collection("productphotos").countDocuments();
  const before = await count();
  assert.equal(
    (await send("POST", "/products", fields, photo, auths.customer.access))
      .status,
    403,
  );
  assert.equal(
    (await send("POST", "/products", fields, Buffer.from("invalid"))).status,
    422,
  );
  assert.equal(
    (await send("POST", "/products", fields, Buffer.alloc(2 * 1024 * 1024 + 1)))
      .status,
    413,
  );
  assert.equal((await send("POST", "/products", fields, null)).status, 422);
  assert.equal(await count(), before);
  const r = await send("POST", "/products", fields, photo);
  assert.equal(r.status, 201);
  const p = (await r.json()).data;
  const image = await fetch(base + p.image);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/webp");
  assert.equal((await send("POST", "/products", fields, photo)).status, 409);
  assert.equal(await count(), before + 1);
  assert.equal(
    (await send("PATCH", "/products/" + p._id, { unit: "2 kg" }, null)).status,
    200,
  );
  assert.equal(
    (
      await send(
        "PATCH",
        "/products/" + p._id,
        { name: "Bad change" },
        Buffer.from("bad"),
      )
    ).status,
    422,
  );
  const after = await ok("GET", "/products/" + fields.slug);
  assert.equal(after.image, p.image);
  assert.equal(after.name, fields.name);
  assert.equal(after.unit, "2 kg");
});

test("archived variant restores as a standalone item with its opening batch", async () => {
  const admin = auths.admin.access;
  const fields = {
    name: "Fixture dumpling",
    description: "Test pack",
    sku: "DUMPLING-10",
    slug: "fixture-dumpling",
    unit: "10 pieces",
    category: "Fresh",
    image: "",
    price: 10000,
    original: 10000,
    organic: false,
    featured: false,
    parent: product._id,
    openingStock: {
      code: "opening",
      store: "market",
      qty: 5,
      expires: new Date(Date.now() + 864000000),
    },
  };
  assert.equal(
    (
      await request("POST", "/products", admin, {
        ...fields,
        openingStock: { ...fields.openingStock, store: "unknown" },
      })
    ).status,
    422,
  );
  const item = await ok("POST", "/products", admin, fields);
  const path = "/products/" + item._id;
  assert.equal((await ok("GET", "/products?q=dumpling")).length, 0);
  await ok("DELETE", path, admin);
  assert.equal(
    (
      await request(
        "GET",
        "/archived-products?variants=true",
        auths.customer.access,
      )
    ).status,
    403,
  );
  assert.ok(
    (await ok("GET", "/archived-products?variants=true", admin)).some(
      (p) => p._id === item._id,
    ),
  );
  assert.equal(
    (await request("PATCH", path, admin, { active: true, parent: item._id }))
      .status,
    422,
  );
  await ok("PATCH", path, admin, { active: true, parent: null });
  const [visible] = await ok("GET", "/products?q=dumpling");
  assert.equal(visible.stock, 5);
  assert.equal(
    (await ok("GET", "/products/fixture-dumpling?store=another")).stock,
    0,
  );
});

test("paid cancellation queues one required refund and restores reserved stock", async () => {
  const customer = auths.customer.access,
    admin = auths.admin.access;
  const before = (await ok("GET", "/products/" + product.slug)).stock;
  await ok("PUT", "/basket", customer, {
    lines: [{ product: product._id, qty: 1 }],
  });
  const o = await ok("POST", "/orders", customer, {
    address: address._id,
    slot: slot._id,
    key: randomUUID(),
    method: "SIMULATED",
  });
  const route = "/orders/" + o._id;
  await ok("POST", route + "/status", customer, { status: "CANCELLED" });
  assert.equal(
    (
      await request("POST", route + "/status", customer, {
        status: "CANCELLED",
      })
    ).status,
    409,
  );
  assert.equal((await ok("GET", "/products/" + product.slug)).stock, before);
  const refunds = (await ok("GET", "/refunds", admin)).filter(
    (r) => r.order === o._id,
  );
  assert.equal(refunds.length, 1);
  const endpoint = "/refunds/" + refunds[0]._id;
  assert.equal(
    (await request("PATCH", endpoint, admin, { status: "REJECTED" })).status,
    409,
  );
  for (const status of ["APPROVED", "REFUNDED"])
    await ok("PATCH", endpoint, admin, { status });
  assert.equal((await ok("GET", route, customer)).status, "REFUNDED");
});

test("failed deliveries retry once and manual assignment enforces capacity and store", async () => {
  const admin = auths.admin.access,
    customer = auths.customer.access;
  await ok("PUT", "/basket", customer, {
    lines: [{ product: product._id, qty: 1 }],
  });
  const o = await ok("POST", "/orders", customer, {
    address: address._id,
    slot: slot._id,
    key: randomUUID(),
    method: "COD",
  });
  const route = "/orders/" + o._id;
  for (const status of ["PREPARING", "PACKED"])
    await ok("POST", route + "/status", admin, { status });
  const partner = auths.delivery.user.id;
  const filter = { _id: new mongoose.Types.ObjectId(partner) };
  const assign = { status: "PARTNER_ASSIGNED", partner };
  for (const change of [
    { deliveryCapacity: 0 },
    { deliveryCapacity: 5, deliveryStores: ["other"] },
  ]) {
    await db.collection("users").updateOne(filter, { $set: change });
    assert.equal(
      (await request("POST", route + "/status", admin, assign)).status,
      409,
    );
  }
  await db
    .collection("users")
    .updateOne(filter, { $set: { deliveryCapacity: 3, deliveryStores: [] } });
  await ok("POST", route + "/status", admin, assign);
  await ok("POST", route + "/assignment", auths.delivery.access, {
    accept: true,
  });
  await ok("POST", route + "/status", auths.delivery.access, {
    status: "DELIVERY_FAILED",
  });
  assert.equal(
    (await request("POST", route + "/retry-delivery", customer)).status,
    403,
  );
  await db
    .collection("orders")
    .updateOne(
      { _id: new mongoose.Types.ObjectId(o._id) },
      { $set: { slotEnd: new Date(Date.now() - 1000) } },
    );
  assert.equal(
    (await request("POST", route + "/retry-delivery", admin)).status,
    409,
  );
  const retrySlot = (
    await db.collection("deliveryslots").insertOne({
      start: new Date(Date.now() + 3600000),
      store: "market",
      label: "Retry slot",
      capacity: 1,
    })
  ).insertedId;
  await ok("POST", route + "/retry-delivery", admin, {
    slot: String(retrySlot),
  });
  assert.equal(
    (await db.collection("deliveryslots").findOne({ _id: retrySlot })).capacity,
    0,
  );
  const retry = await ok("GET", route, admin);
  assert.equal(retry.status, "PACKED");
  assert.equal(retry.partner, undefined);
  assert.equal(retry.accepted, false);
  assert.equal(
    (await request("POST", route + "/retry-delivery", admin)).status,
    409,
  );
  await ok("POST", route + "/status", admin, assign);
});

test("quotes and substitutions use the slot's store and preserve the other store's stock", async () => {
  const admin = auths.admin.access,
    customer = auths.customer.access;
  const east = "fixture-east";
  const start = new Date(Date.now() + 86400000 * 2);
  const slotId = (
    await db
      .collection("deliveryslots")
      .insertOne({ start, label: "East", store: east, capacity: 4 })
  ).insertedId.toString();
  const alt = await ok("GET", "/products/replacement-papaya");
  const original = await ok("GET", "/products/papaya");
  const stock = {
    code: "east",
    store: east,
    expires: new Date(Date.now() + 86400000 * 5),
    delta: 2,
  };
  await ok("PUT", "/basket", customer, {
    lines: [{ product: original._id, qty: 1 }],
  });
  assert.equal(
    (await request("POST", "/quote", customer, { slot: slotId })).status,
    409,
  );
  await ok("POST", "/inventory", admin, { ...stock, product: original._id });
  await ok("POST", "/quote", customer, { slot: slotId });
  const o = await ok("POST", "/orders", customer, {
    address: {
      label: "East",
      line: "East test street",
      store: east,
      postcode: "3060801",
    },
    slot: slotId,
    key: randomUUID(),
    method: "COD",
    substitution: "Contact me",
  });
  const route = "/orders/" + o._id;
  await ok("POST", route + "/status", admin, { status: "PREPARING" });
  await ok("POST", route + "/substitutions", admin, {
    original: original._id,
    alternative: alt._id,
  });
  const [proposal] = await ok("GET", route + "/substitutions", customer);
  const choice = "/substitutions/" + proposal._id;
  assert.equal(
    (await request("PATCH", choice, customer, { accept: true })).status,
    409,
  );
  await ok("POST", "/inventory", admin, { ...stock, product: alt._id });
  await ok("PATCH", choice, customer, { accept: true });
  assert.equal(
    (await ok("GET", "/products/" + alt.slug + "?store=" + east)).stock,
    1,
  );
  assert.equal(
    (await ok("GET", "/products/" + original.slug + "?store=" + east)).stock,
    2,
  );
  assert.equal((await ok("GET", "/products/" + alt.slug)).stock, alt.stock);
});

test("late capture restores the reservation and queues a single refund", async () => {
  const customer = auths.customer.access;
  const before = (await ok("GET", "/products/" + product.slug)).stock;
  await ok("PUT", "/basket", customer, {
    lines: [{ product: product._id, qty: 1 }],
  });
  const o = await ok("POST", "/orders", customer, {
    address: address._id,
    slot: slot._id,
    key: randomUUID(),
    method: "RAZORPAY",
  });
  await db.collection("orders").updateOne(
    { _id: new mongoose.Types.ObjectId(o._id) },
    {
      $set: {
        gatewayId: "order_late",
        reserveUntil: new Date(Date.now() - 1000),
      },
    },
  );
  const payload = {
    event: "payment.captured",
    payload: {
      payment: {
        entity: {
          order_id: "order_late",
          id: "pay_late",
          status: "captured",
          currency: "NPR",
          amount: o.total,
        },
      },
    },
  };
  const sig = createHmac("sha256", secret)
    .update(JSON.stringify(payload))
    .digest("hex");
  for (let i = 0; i < 2; i++)
    assert.equal(
      (
        await request("POST", "/payments/webhook", null, payload, {
          "x-razorpay-signature": sig,
        })
      ).status,
      204,
    );
  const result = await ok("GET", "/orders/" + o._id, customer);
  assert.equal(result.status, "REFUND_PENDING");
  assert.equal(result.refundStatus, "REQUESTED");
  assert.equal((await ok("GET", "/products/" + product.slug)).stock, before);
});

test("staff search spans pages and rejects missing, stale and self changes", async () => {
  const t = auths.admin.access;
  const users = db.collection("users");
  const batch = Array.from({length:101},(_,i)=>({
    name:"Test member "+String(i).padStart(3,"0"),email:"member"+i+"@fresh.example",role:"customer"
  }));
  await users.insertMany(batch);
  try {
    const first = await request("GET","/staff?q=Test%20member",t);
    assert.equal(first.data.length,100);
    assert.equal(first.body.meta.hasMore,true);
    const next = await request("GET","/staff?q=Test%20member&page=2",t);
    assert.equal(next.body.meta.hasMore,false);
    const [last]=await ok("GET","/staff?q=MEMBER100%40fresh.example",t);
    assert.equal(last.id,next.data[0].id);
    assert.equal(last.email,"m***@fresh.example");
    assert.equal((await request("PATCH","/staff/"+last.id,t,{role:"admin",previousRole:"support"})).status,409);
    assert.equal((await request("PATCH","/staff/"+auths.admin.user.id,t,{role:"customer"})).status,409);
    assert.equal((await request("PATCH","/staff/"+new mongoose.Types.ObjectId(),t,{role:"warehouse"})).status,404);
    assert.equal((await users.findOne({email:batch[100].email})).role,"customer");
  } finally { await users.deleteMany({email:{$in:batch.map(u=>u.email)}}); }
});

test("public saved product lookup includes the selected pack and hides archived products", async () => {
  const pack = await ok("GET","/products/gala-apples-250g");
  const body = {ids:[pack._id, product._id]};
  const result = await request("POST","/products/saved?limit=1",null,body);
  assert.equal(result.body.meta.total,2);
  const next = await ok("POST","/products/saved?limit=1&page=2",null,body);
  assert.deepEqual(new Set([result.data[0]._id,next[0]._id]),new Set(body.ids));
  assert.deepEqual(await ok("POST","/products/saved",null,{ids:[]}),[]);
  const hidden = await db.collection("products").findOne({active:false});
  assert.ok(hidden);
  assert.deepEqual(await ok("POST","/products/saved",null,{ids:[String(hidden._id)]}),[]);
  const offers = await request("GET","/products?offers=true&page=2&limit=16");
  assert.equal(offers.data.length,16);
  assert.ok(offers.data.every(p=>p.original>p.price && !p.parent));
});

test("API inventory lists the real customer and staff paths separately", async () => {
  const {paths} = (await request("GET", "/openapi.json")).body;
  for (const path of ["/auth/refresh","/auth/staff/refresh","/auth/logout","/auth/staff/logout","/products/saved"]) {
    assert.ok(paths[path]?.post, path);
  }
  for (const path of ["/admin/dashboard","/admin/analytics","/admin/orders/{id}","/admin/payments"]) {
    assert.ok(paths[path]?.get,path);
  }
  assert.ok(!Object.keys(paths).some(path=>path.includes(",")));
});
