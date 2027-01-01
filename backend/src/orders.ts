import flow from "../../shared/orderFlow.json" with { type: "json" };
import { assignCourier } from "./assignment.js";
import { Replacement } from "./fulfillment.js";
import { Router } from "express";
import mongoose, { type ClientSession } from "mongoose";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { cfg, prod } from "./config.js";
import { auth, allow, fail } from "./auth.js";
import { addressSchema, id, lines } from "./catalog.js";
import {
  Order,
  Batch,
  Product,
  Slot,
  Store,
  Coupon,
  Basket,
  Address,
  Notice,
  User,
  Refund,
  Webhook,
  Location,
} from "./models.js";
export const active = flow.active;
export function visible(u: any) {
  return u.role === "admin" || u.role === "warehouse"
    ? {}
    : u.role === "dispatch"
      ? { status: { $in: ["PACKED", ...active] } }
      : u.role === "delivery"
        ? { partner: u._id }
        : { user: u._id };
}
export const currency = (n: number, iso = "NPR") =>
  (iso === "NPR" ? "रु" : iso) + " " + (n / 100).toFixed(2);
export function totals(subtotal: number, percent: number, bps: number) {
  const discount = Math.floor((subtotal * percent) / 100),
    tax = Math.round(((subtotal - discount) * bps) / 10000),
    fee = subtotal >= 79840 ? 0 : 4640;
  return {
    subtotal,
    discount,
    tax,
    fee,
    total: subtotal - discount + tax + fee,
  };
}
const hmac = (s: string, k: string) =>
  createHmac("sha256", k).update(s).digest("hex");
export function matches(a: string, b: string) {
  return (
    a.length === b.length &&
    /^[a-f\d]+$/.test(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
async function change(
  o: any,
  status: string,
  actor: any,
  session: ClientSession,
) {
  if (status === "REFUND_PENDING") {
    const reason =
      o.status === "CONFIRMED"
        ? "Paid order cancelled"
        : "Payment captured after cancellation or expiry";
    await Refund.updateOne(
      { order: o._id },
      {
        $setOnInsert: {
          user: o.user,
          reason,
          status: "REQUESTED",
          mandatory: true,
        },
      },
      { upsert: true, session },
    );
  }
  o.status = status;
  if (active.includes(status) && !o.trackingStartedAt)
    o.trackingStartedAt = new Date();
  if (["DELIVERED", "DELIVERY_FAILED", "CANCELLED"].includes(status))
    o.trackingCompletedAt = new Date();
  o.timeline.push({ status, at: new Date(), actor });
  await o.save({ session });
  await Notice.create(
    [
      {
        user: o.user,
        text:
          "Order " +
          String(o._id).slice(-6) +
          " · " +
          status.replaceAll("_", " ").toLowerCase(),
      },
    ],
    { session },
  );
}
async function release(o: any, session: ClientSession) {
  for (const item of o.items)
    for (const l of item.allocations)
      await Batch.updateOne(
        { _id: l.batch },
        { $inc: { qty: l.qty } },
        { session },
      );
  await Slot.updateOne({ _id: o.slot }, { $inc: { capacity: 1 } }, { session });
}
export async function expireOrders() {
  const rows = await Order.find({
    status: "PENDING_PAYMENT",
    reserveUntil: { $lt: new Date() },
  }).limit(100);
  for (const row of rows)
    await mongoose.connection.transaction(async (session) => {
      const o = await Order.findOne({
        _id: row._id,
        status: "PENDING_PAYMENT",
      }).session(session);
      if (o) {
        await release(o, session);
        await change(o, "PAYMENT_FAILED", o.user, session);
      }
    });
}
const keyId = () => process.env.RAZORPAY_KEY_ID || "";
export function gatewayMode() {
  const mode = process.env.RAZORPAY_MODE || (prod ? "off" : "test");
  if (!process.env.RAZORPAY_KEY_SECRET || !process.env.RAZORPAY_WEBHOOK_SECRET)
    return null;
  if (mode === "test" && /^rzp_test_[a-zA-Z0-9]+$/.test(keyId())) return "test";
  if (prod && mode === "live" && /^rzp_live_[a-zA-Z0-9]+$/.test(keyId())) return "live";
  return null;
}
export const gatewayReady = () => !!gatewayMode();
export function checkGatewayMode(order: {gatewayMode?:string}) {
  // Orders created before mode tracking were sandbox-only.
  if ((order.gatewayMode || "test") !== gatewayMode())
    fail(409, "Order belongs to a different payment environment.");
}
export async function gateway(
  path: string,
  body?: object,
  extra: Record<string, string> = {},
) {
  if (!gatewayReady()) fail(503, "Payment gateway is unavailable.");
  const r = await fetch("https://api.razorpay.com/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization:
        "Basic " +
        Buffer.from(keyId() + ":" + process.env.RAZORPAY_KEY_SECRET).toString(
          "base64",
        ),
      "Content-Type": "application/json",
      ...extra,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) fail(502, "Payment provider request failed.");
  return r.json() as Promise<any>;
}
export async function captured(pay: any, event: string) {
  if (!/^pay_[a-zA-Z0-9]+$/.test(pay?.id) || !/^order_[a-zA-Z0-9]+$/.test(pay?.order_id))
    fail(422, "Invalid payment reference.");
  await mongoose.connection.transaction(async (session) => {
    if (await Webhook.exists({ event }).session(session)) return;
    const o = await Order.findOne({ method: "RAZORPAY", gatewayId: pay.order_id }).session(session);
    if (
      !o ||
      o.total !== pay.amount ||
      pay.currency !== (o.currency || "INR") ||
      pay.status !== "captured"
    )
      fail(409, "Payment could not be matched.");
    checkGatewayMode(o);
    if (!o.paid) {
      if (
        o.status === "PENDING_PAYMENT" &&
        o.reserveUntil &&
        o.reserveUntil <= Date.now()
      ) {
        await release(o, session);
        await change(o, "PAYMENT_FAILED", o.user, session);
      }
      o.paid = true;
      o.paidAt = new Date();
      o.paymentId = pay.id;
      await change(
        o,
        o.status === "PENDING_PAYMENT" ? "CONFIRMED" : "REFUND_PENDING",
        o.user,
        session,
      );
    }
    await Webhook.create([{ event }], { session });
  });
}
export async function webhook(req: any, res: any) {
  if (!gatewayReady()) fail(503, "Payment gateway is unavailable.");
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (
    !secret ||
    !matches(
      hmac(req.body, secret),
      String(req.headers["x-razorpay-signature"] || ""),
    )
  )
    fail(400, "Invalid signature.");
  const e = JSON.parse(req.body.toString());
  if (e.event === "payment.captured") {
    const payment = e.payload?.payment?.entity;
    await captured(payment, "capture-" + payment?.id);
  }
  if (e.event === "payment.failed") {
    const p = e.payload?.payment?.entity;
    if (
      !p ||
      typeof p.id !== "string" ||
      !/^pay_[a-zA-Z0-9]+$/.test(p.id) ||
      typeof p.order_id !== "string" ||
      p.status !== "failed"
    )
      fail(422, "Invalid failed payment event.");
    const o = await Order.findOne({
      method: "RAZORPAY",
      gatewayId: p.order_id,
    });
    if (!o || p.amount !== o.total || p.currency !== (o.currency || "INR"))
      fail(409, "Payment could not be matched.");
    checkGatewayMode(o);
    const admins = await User.find({
      role: "admin",
      restricted: { $ne: true },
    }).select("_id");
    for (const recipient of [o.user, ...admins.map((u) => u._id)])
      await Notice.updateOne(
        { eventKey: "payment-failed:" + p.id + ":" + recipient },
        {
          $setOnInsert: {
            user: recipient,
            text:
              "Payment attempt failed for order #" + String(o._id).slice(-8),
            read: false,
          },
        },
        { upsert: true },
      );
  }
  res.sendStatus(204);
}
export const sales = Router();
sales.use(auth);
sales.post("/orders", allow("customer"), async (req, res) => {
  const v = z
    .object({
      key: z.string().uuid(),
      expected: z.object({ lines, total: z.number().int().nonnegative() }).optional(),
      address: z.union([id, addressSchema]),
      slot: id,
      method: z.enum(["COD", "SIMULATED", "RAZORPAY"]),
      phone: z
        .string()
        .trim()
        .regex(/^[+\d ()-]{7,24}$/)
        .optional(),
      coupon: z.string().max(30).default(""),
      notes: z.string().max(500).default(""),
      substitution: z
        .enum(["No substitutions", "Contact me"])
        .default("No substitutions"),
    })
    .parse(req.body);
  if (
    (v.method === "SIMULATED" && prod) ||
    (v.method === "RAZORPAY" && !gatewayReady())
  )
    fail(400, "Payment method unavailable.");
  const user = res.locals.user._id;
  let result;
  try {
    result = await mongoose.connection.transaction(async (session) => {
      const old = await Order.findOne({ user, key: v.key }).session(session);
      if (old) return old;
      const addr =
        typeof v.address === "string"
          ? await Address.findOne({ _id: v.address, user }).session(session)
          : new Address({ ...v.address, user });
      const store =
        addr &&
        (await Store.findOne({
          code:
            addr.store ||
            (await Slot.findById(v.slot).select("store").session(session))
              ?.store ||
            "market",
          postcodes: addr.postcode,
        }).session(session));
      if (!addr || !store) fail(422, "Address is outside our delivery area.");
      const b = await Basket.findOne({ user }).session(session);
      if (!b?.lines.length) fail(400, "Your basket is empty.");
      if (v.expected) {
        const quantities = new Map(v.expected.lines.map(line => [line.product, line.qty]));
        if (quantities.size !== b.lines.length ||
            b.lines.some((line: {product:unknown; qty:number}) => quantities.get(String(line.product)) !== line.qty))
          fail(409, "Your basket changed. Review your items before placing the order.");
      }
      const slot = await Slot.findOneAndUpdate(
        {
          _id: v.slot,
          store: store.code,
          start: { $gt: new Date() },
          capacity: { $gt: 0 },
        },
        { $inc: { capacity: -1 } },
        { session },
      );
      if (!slot) fail(409, "Slot is no longer available.");
      const items = [];
      let subtotal = 0;
      for (const l of b.lines) {
        const p = await Product.findOne({
          _id: l.product,
          active: true,
        }).session(session);
        if (!p) fail(409, "Product unavailable.");
        let needed = l.qty;
        const allocations = [];
        for (const batch of await Batch.find({
          product: p._id,
          store: store.code,
          expires: { $gt: slot.start },
          qty: { $gt: 0 },
        })
          .sort("expires")
          .session(session)) {
          const qty = Math.min(needed, batch.qty);
          batch.qty -= qty;
          await batch.save({ session });
          allocations.push({ batch: batch._id, qty });
          needed -= qty;
          if (!needed) break;
        }
        if (needed) fail(409, "Insufficient stock for " + p.name);
        items.push({
          original: p.original,
          image: p.image,
          sku: p.sku,
          category: p.category,
          product: p._id,
          name: p.name,
          unit: p.unit,
          price: p.price,
          qty: l.qty,
          allocations,
        });
        subtotal += p.price * l.qty;
      }
      const coupon = v.coupon
        ? await Coupon.findOne({
            code: v.coupon.toUpperCase(),
            minimum: { $lte: subtotal },
          }).session(session)
        : null;
      if (v.coupon && !coupon) fail(422, "Coupon is invalid for this basket.");
      const calculated = totals(subtotal, coupon?.percent || 0, cfg.TAX_BPS);
      if (v.expected && calculated.total !== v.expected.total)
        fail(409, "Your total changed. Review the new total before placing the order.");
      const status = v.method === "RAZORPAY" ? "PENDING_PAYMENT" : "CONFIRMED";
      if (!addr.store) {
        addr.store = store.code;
      }
      if (addr.isNew || addr.isModified("store")) await addr.save({ session });
      const [o] = await Order.create(
        [
          {
            ...v,
            contact: { email: res.locals.user.email, phone: v.phone },
            currency: "NPR",
            gatewayMode: v.method === "RAZORPAY" ? gatewayMode() : undefined,
            user,
            items,
            address: {
              addressId: addr._id,
              location: addr.location,
              city: addr.city,
              landmark: addr.landmark,
              label: addr.label,
              line: addr.line,
              postcode: addr.postcode,
              lat: addr.lat,
              lng: addr.lng,
            },
            store: store.code,
            pickupLocation: store.point,
            slotEnd: new Date(slot.start.getTime() + 3 * 3600000),
            slotLabel: slot.label,
            ...calculated,
            status,
            paid: v.method === "SIMULATED",
            paidAt: v.method === "SIMULATED" ? new Date() : undefined,
            reserveUntil: new Date(Date.now() + 15 * 60000),
            timeline: [{ status, at: new Date(), actor: user }],
          },
        ],
        { session },
      );
      b.lines = [];
      await b.save({ session });
      await Notice.create(
        [{ user, text: "Order received · " + status.toLowerCase() }],
        { session },
      );
      return o;
    });
  } catch (e: any) {
    if (e.code !== 11000) throw e;
    result = await Order.findOne({ user, key: v.key });
    if (!result) throw e;
  }
  res.status(201).json({ data: result });
});
sales.get("/orders", async (_req, res) =>
  res.json({
    data: await Order.find(visible(res.locals.user))
      .sort("-createdAt")
      .limit(100),
  }),
);
sales.get("/orders/:id", async (req, res) => {
  const u = res.locals.user;
  const o = await Order.findOne({
    _id: id.parse(req.params.id),
    ...visible(u),
  }).select("+otpSalt");
  if (!o) fail(404, "Order unavailable.");
  const result = o.toObject();
  delete result.otpSalt;
  if (
    o.paid &&
    ["DELIVERED", "REFUND_PENDING", "REFUNDED"].includes(o.status)
  ) {
    result.refundStatus = (
      await Refund.findOne({ order: o._id }).select("status")
    )?.status;
  }
  if (u.role === "customer" && active.includes(o.status) && o.partner)
    result.partnerName = (await User.findById(o.partner).select("name"))?.name;
  if (u.role === "admin") {
    const people = await User.find({
      _id: { $in: [o.user, o.partner].filter(Boolean) },
    })
      .select("name")
      .lean<{ _id: mongoose.Types.ObjectId; name: string }[]>();
    const names = new Map(
      people.map((person) => [String(person._id), person.name]),
    );
    result.customerName = names.get(String(o.user));
    result.partnerName = names.get(String(o.partner));
  }
  if (
    String(o.user) === String(u._id) &&
    o.status === "OUT_FOR_DELIVERY" &&
    (o.attempts ?? 0) < 5 &&
    o.otpSalt &&
    o.otpExpires > Date.now()
  )
    result.deliveryCode = otp(o);
  res.json({ data: result });
});
function otp(o: any) {
  return String(
    parseInt(
      hmac(String(o._id) + o.otpSalt, cfg.JWT_ACCESS_SECRET).slice(0, 10),
      16,
    ) % 1000000,
  ).padStart(6, "0");
}
function issueDeliveryCode(o: any) {
  const oldCode = o.otpSalt ? otp(o) : null;
  do {
    o.otpSalt = randomBytes(16).toString("hex");
  } while (otp(o) === oldCode);
  o.otpHash = hmac(otp(o), cfg.JWT_ACCESS_SECRET);
  o.attempts = 0;
  o.otpExpires = new Date(Date.now() + 3600000);
}

sales.post("/orders/:id/delivery-code", allow("customer"), async (req, res) => {
  await mongoose.connection.transaction(async (session) => {
    const o = await Order.findOne({
      _id: id.parse(req.params.id),
      user: res.locals.user._id,
      status: "OUT_FOR_DELIVERY",
    })
      .select("+otpSalt +otpHash")
      .session(session);
    if (!o) fail(404, "Delivery unavailable.");
    if (
      (o.attempts ?? 0) < 5 &&
      o.otpSalt &&
      o.otpHash &&
      o.otpExpires > Date.now()
    )
      fail(409, "Your delivery code is still valid.");
    if (o.otpRenewedAt && Date.now() - o.otpRenewedAt.getTime() < 60000)
      fail(429, "Wait a minute before requesting another code.");
    issueDeliveryCode(o);
    o.otpRenewedAt = new Date();
    await o.save({ session });
    await Notice.create(
      [{ user: o.partner, text: "The customer has a new delivery code." }],
      { session },
    );
  });
  res.sendStatus(204);
});

sales.post("/orders/:id/retry-delivery", allow("admin"), async (req, res) => {
  const retrySlot = id.optional().parse(req.body?.slot);
  await mongoose.connection.transaction(async (session) => {
    const o = await Order.findOne({
      _id: id.parse(req.params.id),
      status: "DELIVERY_FAILED",
    }).session(session);
    if (!o) fail(409, "Only failed deliveries can be returned to dispatch.");
    // A second attempt reuses the packed goods. Only a reschedule moves capacity.
    if (retrySlot && retrySlot !== String(o.slot)) {
      const slot = await Slot.findOneAndUpdate(
        {
          _id: retrySlot,
          store: o.store || "market",
          start: { $gt: new Date() },
          capacity: { $gt: 0 },
        },
        { $inc: { capacity: -1 } },
        { returnDocument: "after", session },
      );
      if (!slot) fail(409, "Choose an available slot for this store.");
      const substitutes = await Replacement.find({
        order: o._id,
        status: "ACCEPTED",
      }).session(session);
      const batches = o.items.flatMap((item: any) => {
        const replacement = substitutes.find(
          (r) => String(r.original) === String(item.product),
        );
        return (replacement || item).allocations.map((a: any) => a.batch);
      });
      const count = await Batch.countDocuments({
        _id: { $in: batches },
        expires: { $gt: slot.start },
      }).session(session);
      if (count !== new Set(batches.map(String)).size)
        fail(
          409,
          "The packed stock expires before that slot. Choose an earlier slot.",
        );
      await Slot.updateOne(
        { _id: o.slot },
        { $inc: { capacity: 1 } },
        { session },
      );
      o.slot = slot._id;
      o.slotLabel = slot.label;
      o.slotEnd = new Date(+slot.start + 3 * 3600000);
    } else if (o.slotEnd && o.slotEnd <= Date.now())
      fail(409, "The original delivery window has ended. Select another slot.");

    o.partner = undefined;
    o.accepted = false;
    o.dispatcher = undefined;
    o.estimatedArrival = undefined;
    o.distanceRemaining = undefined;
    o.lastLocationUpdate = undefined;
    o.trackingStartedAt = undefined;
    o.trackingCompletedAt = undefined;
    o.otpHash = undefined;
    o.otpSalt = undefined;
    o.otpExpires = undefined;
    o.otpRenewedAt = undefined;
    o.attempts = 0;
    await Location.deleteOne({ order: o._id }, { session });
    await change(o, "PACKED", res.locals.user._id, session);
  });
  res.sendStatus(204);
});

sales.post("/orders/:id/status", async (req, res) => {
  const { status, partner, code, expectedPartner } = z
    .object({
      status: z.enum([
        "PREPARING",
        "PACKED",
        "PARTNER_ASSIGNED",
        "PICKED_UP",
        "OUT_FOR_DELIVERY",
        "DELIVERED",
        "CANCELLED",
        "DELIVERY_FAILED",
      ]),
      partner: id.optional(),
      expectedPartner: id.nullable().optional(),
      code: z
        .string()
        .regex(/^\d{6}$/)
        .optional(),
    })
    .parse(req.body);
  const u = res.locals.user;
  const bad = await mongoose.connection.transaction(async (session) => {
    const o = await Order.findOne({
      _id: id.parse(req.params.id),
      ...visible(u),
    })
      .select("+otpSalt +otpHash")
      .session(session);
    if (!o) fail(404, "Order unavailable.");
    if (
      status === "PARTNER_ASSIGNED" &&
      expectedPartner !== undefined &&
      (o.partner ? String(o.partner) : null) !== expectedPartner
    )
      fail(409, "Assignment changed. Refresh the order.");
    const staff = ["admin", "warehouse"].includes(u.role);
    const next = (flow.next as Record<string, string>)[o.status];
    const valid =
      (staff && next === status && ["PREPARING", "PACKED"].includes(status)) ||
      (status === "PARTNER_ASSIGNED" &&
        ["admin", "dispatch"].includes(u.role) &&
        (next === status ||
          (o.status === "PARTNER_ASSIGNED" &&
            expectedPartner === String(o.partner) &&
            String(o.partner) !== partner))) ||
      (u.role === "delivery" &&
        next === status &&
        active.includes(o.status) &&
        (status !== "PICKED_UP" || o.accepted === true)) ||
      (status === "DELIVERY_FAILED" &&
        u.role === "delivery" &&
        active.includes(o.status)) ||
      (status === "CANCELLED" &&
        ["admin", "customer"].includes(u.role) &&
        flow.cancellable.includes(o.status));
    if (!valid) fail(409, "Transition is unavailable.");
    if (
      status === "PACKED" &&
      (await Replacement.exists({ order: o._id, status: "PROPOSED" }).session(
        session,
      ))
    )
      fail(409, "Awaiting a substitution decision.");
    if (status === "PACKED") o.packer = u._id;
    if (status === "PARTNER_ASSIGNED") {
      if (!partner) fail(422, "Select a delivery partner.");
      await assignCourier(o, u._id, session, partner);
      await Notice.create(
        [{ user: partner, text: "A delivery has been assigned to you." }],
        { session },
      );
    }
    if (status === "OUT_FOR_DELIVERY") issueDeliveryCode(o);
    if (status === "DELIVERED") {
      if (
        !o.otpHash ||
        !o.otpExpires ||
        o.attempts >= 5 ||
        o.otpExpires <= Date.now()
      )
        fail(409, "Delivery code expired or locked.");
      if (!code || !matches(o.otpHash, hmac(code, cfg.JWT_ACCESS_SECRET))) {
        o.attempts = (o.attempts ?? 0) + 1;
        await o.save({ session });
        return true;
      }
      if (o.method === "COD") {
        o.paid = true;
        o.paidAt = new Date();
      }
    }
    if (status === "CANCELLED") await release(o, session);
    if (["DELIVERED", "DELIVERY_FAILED"].includes(status))
      await Location.deleteOne({ order: o._id }, { session });
    await change(
      o,
      status === "CANCELLED" && o.paid ? "REFUND_PENDING" : status,
      u._id,
      session,
    );
    return false;
  });
  if (bad) fail(422, "Incorrect delivery code.");
  res.sendStatus(204);
});
sales.get("/partners", allow("admin", "dispatch"), async (_req, res) =>
  res.json({
    data: await User.find({ role: "delivery", online: true }).select("name"),
  }),
);
sales.post("/availability", allow("delivery", "support"), async (req, res) => {
  await User.updateOne(
    { _id: res.locals.user._id },
    { online: z.boolean().parse(req.body.online) },
  );
  res.sendStatus(204);
});
sales.post("/orders/:id/payment", async (req, res) => {
  const o = await Order.findOne({
    method: "RAZORPAY",
    _id: id.parse(req.params.id),
    user: res.locals.user._id,
    status: "PENDING_PAYMENT",
    reserveUntil: { $gt: new Date() },
  });
  if (!o) fail(409, "Payment reservation unavailable.");
  checkGatewayMode(o);
  if (!o.gatewayId) {
    const g = await gateway("orders", {
      amount: o.total,
      currency: o.currency || "INR",
      receipt: String(o._id),
    });
    if (!/^order_[a-zA-Z0-9]+$/.test(g.id) || g.amount !== o.total || g.currency !== (o.currency || "INR"))
      fail(502, "Invalid payment order.");
    await Order.updateOne(
      { _id: o._id, gatewayId: null, status: "PENDING_PAYMENT" },
      { gatewayId: g.id },
    );
  }
  const current = await Order.findOne({ _id: o._id, status: "PENDING_PAYMENT", reserveUntil: { $gt: new Date() } });
  if (!current?.gatewayId) fail(409, "Payment reservation unavailable.");
  res.json({
    data: {
      key: keyId(),
      order_id: current.gatewayId,
      amount: o.total,
      currency: o.currency || "INR",
    },
  });
});
sales.post("/orders/:id/verify-payment", async (req, res) => {
  const v = z
    .object({
      razorpay_payment_id: z.string().regex(/^pay_[a-zA-Z0-9]+$/),
      razorpay_signature: z.string().max(128),
    })
    .parse(req.body);
  const o = await Order.findOne({
    _id: id.parse(req.params.id),
    user: res.locals.user._id,
    method: "RAZORPAY",
  });
  if (
    !o ||
    !gatewayReady() ||
    !matches(
      hmac(
        o.gatewayId + "|" + v.razorpay_payment_id,
        process.env.RAZORPAY_KEY_SECRET!,
      ),
      v.razorpay_signature,
    )
  )
    fail(400, "Payment verification failed.");
  checkGatewayMode(o);
  const p = await gateway("payments/" + v.razorpay_payment_id);
  if (p.id !== v.razorpay_payment_id || p.order_id !== o.gatewayId) fail(409, "Payment mismatch.");
  await captured(p, "capture-" + p.id);
  res.sendStatus(204);
});
sales.get("/orders/:id/invoice", async (req, res) => {
  const o = await Order.findOne({
    _id: id.parse(req.params.id),
    ...(res.locals.user.role === "admin" ? {} : { user: res.locals.user._id }),
  });
  if (!o) fail(404, "Order unavailable.");
  res
    .attachment("fresh-shope-" + o._id + ".txt")
    .send(
      [
        "Fresh Shope · Order invoice",
        String(o._id),
        o.createdAt.toISOString(),
        o.address.line,
        ...o.items.map(
          (l: any) =>
            l.name +
            " × " +
            l.qty +
            "  " +
            currency(l.price * l.qty, o.currency || "INR"),
        ),
        "Subtotal " + currency(o.subtotal, o.currency || "INR"),
        "Discount " + currency(o.discount, o.currency || "INR"),
        "Delivery " + currency(o.fee, o.currency || "INR"),
        "Tax " + currency(o.tax, o.currency || "INR"),
        "Total " + currency(o.total, o.currency || "INR"),
        o.method,
      ].join("\n"),
    );
});
sales.post("/refunds", async (req, res) => {
  const v = z
    .object({ order: id, reason: z.string().min(4).max(1000) })
    .parse(req.body);
  if (
    !(await Order.exists({
      _id: v.order,
      user: res.locals.user._id,
      paid: true,
      status: { $in: ["DELIVERED", "REFUND_PENDING"] },
    }))
  )
    fail(409, "Order is ineligible.");
  res.status(201).json({
    data: await Refund.create({
      ...v,
      user: res.locals.user._id,
      status: "REQUESTED",
    }),
  });
});
