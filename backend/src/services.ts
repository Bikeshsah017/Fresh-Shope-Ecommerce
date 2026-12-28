import { Router } from "express";
import { z } from "zod";
import { Redis } from "ioredis";
import { Queue, Worker } from "bullmq";
import nodemailer from "nodemailer";
import { createAdapter } from "@socket.io/redis-adapter";
import type { Server } from "socket.io";
import { preparePhoto, storePhoto, productUpload } from "./productPhotos.js";
import { v2 as cloudinary } from "cloudinary";
import rateLimit from "express-rate-limit";
import { auth, allow, fail } from "./auth.js";
import { id } from "./catalog.js";
import { active, totals, gateway } from "./orders.js";
import {
  Order,
  Store,
  Basket,
  Slot,
  Batch,
  Product,
  Coupon,
  Notice,
  User,
  Location,
  Audit,
  Review,
  Refund,
} from "./models.js";
import { cfg, prod } from "./config.js";
import { membership } from "./operations.js";
import mongoose from "mongoose";
export const services = Router();
services.use(auth);
services.post("/quote", async (req, res) => {
  const coupon = z.string().max(30).default("").parse(req.body.coupon);
  const b = await Basket.findOne({ user: res.locals.user._id });
  const slot = req.body.slot
    ? await Slot.findOne({
        _id: id.parse(req.body.slot),
        start: { $gt: new Date() },
        capacity: { $gt: 0 },
      })
    : null;
  if (req.body.slot && !slot) fail(409, "Choose an available delivery slot.");
  let subtotal = 0;
  for (const l of b?.lines || []) {
    const p = await Product.findOne({ _id: l.product, active: true });
    if (!p) fail(409, "Product unavailable.");
    if (slot) {
      const batches = await Batch.find({
        product: p._id,
        store: slot.store,
        expires: { $gt: slot.start },
      }).select("qty");
      if (batches.reduce((sum, b) => sum + b.qty, 0) < l.qty)
        fail(
          409,
          p.name +
            " has insufficient stock for this delivery slot. Choose another slot or update your basket.",
        );
    }
    subtotal += p.price * l.qty;
  }
  const c = coupon
    ? await Coupon.findOne({
        code: coupon.toUpperCase(),
        minimum: { $lte: subtotal },
      })
    : null;
  if (coupon && !c) fail(422, "Coupon is invalid for this basket.");
  res.json({ data: totals(subtotal, c?.percent || 0, cfg.TAX_BPS) });
});
services.get(
  "/routing/:id",
  rateLimit({ windowMs: 60000, limit: 30 }),
  async (req, res) => {
    const u = res.locals.user;
    const order = await Order.findOne({
      _id: id.parse(req.params.id),
      status: { $in: active },
    });
    if (
      !order ||
      (!["warehouse", "admin", "dispatch"].includes(u.role) &&
        ![String(order.user), String(order.partner)].includes(String(u._id)))
    )
      fail(403, "Route unavailable.");
    if (
      !process.env.ROUTING_API_URL ||
      order.address.lng == null ||
      order.address.lat == null
    ) {
      res.json({ data: null });
      return;
    }
    const sample = await Location.findOne({ order: order._id });
    const store = await Store.findOne({ code: "market" });
    const start =
      sample?.point.coordinates ||
      order.pickupLocation?.coordinates ||
      store.point.coordinates;
    const path =
      process.env.ROUTING_API_URL.replace(/\/$/, "") +
      "/route/v1/driving/" +
      start.join(",") +
      ";" +
      order.address.lng +
      "," +
      order.address.lat +
      "?overview=full&steps=true&geometries=geojson";
    const r = await fetch(path, {
      signal: AbortSignal.timeout(6000),
      headers: process.env.ROUTING_TOKEN
        ? { Authorization: "Bearer " + process.env.ROUTING_TOKEN }
        : {},
    });
    const v: any = await r.json();
    if (!r.ok || v.code !== "Ok") fail(503, "Road routing unavailable.");
    const route = v.routes?.[0];
    if (
      !route ||
      !Number.isFinite(route.duration) ||
      !Number.isFinite(route.distance) ||
      !Array.isArray(route.geometry?.coordinates) ||
      route.geometry.coordinates.length < 2 ||
      !route.geometry.coordinates.every(
        (p: unknown) =>
          Array.isArray(p) &&
          p.length === 2 &&
          Number.isFinite(p[0]) &&
          Number.isFinite(p[1]) &&
          Math.abs(p[0]) <= 180 &&
          Math.abs(p[1]) <= 90,
      )
    )
      fail(503, "Road routing unavailable.");
    const { distance, duration, geometry } = route;
    const arrival = new Date(Date.now() + duration * 1000);
    const updated = await Order.updateOne(
      { _id: order._id, partner: order.partner, status: { $in: active } },
      { $set: { distanceRemaining: distance, estimatedArrival: arrival } },
    );
    if (!updated.matchedCount) fail(409, "Delivery changed.");
    const toRad = (n: number) => (n * Math.PI) / 180;
    const [lon, lat] = start;
    const hav =
      Math.sin(toRad(order.address.lat - lat) / 2) ** 2 +
      Math.cos(toRad(lat)) *
        Math.cos(toRad(order.address.lat)) *
        Math.sin(toRad(order.address.lng - lon) / 2) ** 2;
    const directMeters = 12742000 * Math.asin(Math.sqrt(Math.min(1, hav)));
    const radius = Number(process.env.ARRIVAL_RADIUS_METERS || 75);
    const data = {
      distance,
      duration,
      geometry,
      arrival,
      nearDestination:
        !!sample &&
        Date.now() - sample.at.getTime() < 90000 &&
        directMeters + sample.accuracy <= radius,
      steps: (route.legs?.[0]?.steps || []).map((s: any) =>
        [s.maneuver?.type, s.maneuver?.modifier, s.name]
          .filter(Boolean)
          .join(" "),
      ),
    };
    const channel = req.app
      .get("deliverySocket")
      ?.to("delivery:" + order._id + ":" + order.partner);
    channel?.emit("delivery:route:update", {
      deliveryId: String(order._id),
      ...data,
    });
    channel?.emit("delivery:eta:update", {
      deliveryId: String(order._id),
      arrival,
      distance,
    });
    res.json({ data });
  },
);
services.get("/payments", async (_req, res) =>
  res.json({
    data: await Order.find({ user: res.locals.user._id })
      .select("method currency total paid status paymentId createdAt")
      .sort("-createdAt"),
  }),
);
services.get("/refunds", async (_req, res) => {
  const refunds = await Refund.find(
    res.locals.user.role === "admin" ? {} : { user: res.locals.user._id },
  )
    .sort("-createdAt")
    .lean();
  const requested = refunds.filter(
    (r) => r.status === "REQUESTED" && !r.mandatory,
  );
  const pending = new Set(
    (
      await Order.find({
        _id: { $in: requested.map((r) => r.order) },
        status: "REFUND_PENDING",
      }).distinct("_id")
    ).map(String),
  );
  res.json({
    data: refunds.map((r) => ({
      ...r,
      mandatory: !!r.mandatory || pending.has(String(r.order)),
    })),
  });
});
services.patch("/refunds/:id", allow("admin"), async (req, res) => {
  const status = z
    .enum(["APPROVED", "REJECTED", "REFUNDED"])
    .parse(req.body.status);
  if (status === "REFUNDED") {
    const refund = await Refund.findOne({
      _id: id.parse(req.params.id),
      status: "APPROVED",
    });
    if (!refund) fail(409, "Refund unavailable.");
    const order = await Order.findById(refund.order);
    if (order.method === "RAZORPAY") {
      const body = {
        amount: order.total,
        speed: "normal",
        receipt: String(refund._id),
      };
      const result = await gateway(
        "payments/" + order.paymentId + "/refund",
        body,
        { "X-Refund-Idempotency": String(refund._id) },
      );
      const verified = await gateway(
        "refunds/" + encodeURIComponent(result.id),
      );
      if (
        verified.status !== "processed" ||
        verified.payment_id !== order.paymentId ||
        verified.amount !== order.total
      )
        fail(
          409,
          "Provider refund pending. Retry reconciliation after processing.",
        );
    }
  }
  await mongoose.connection.transaction(async (session) => {
    const refund = await Refund.findOne({
      _id: id.parse(req.params.id),
      status: status === "REFUNDED" ? "APPROVED" : "REQUESTED",
    }).session(session);
    if (!refund) fail(409, "Refund unavailable.");
    const o = await Order.findById(refund.order).session(session);

    if (
      status === "REJECTED" &&
      (refund.mandatory || o.status === "REFUND_PENDING")
    )
      fail(
        409,
        "This payment must be refunded. Approve the refund to proceed.",
      );
    refund.status = status;
    await refund.save({ session });
    if (status !== "REJECTED") {
      o.status = status === "REFUNDED" ? "REFUNDED" : "REFUND_PENDING";
      o.timeline.push({
        status: o.status,
        actor: res.locals.user._id,
        at: new Date(),
      });
      await o.save({ session });
    }
    await Notice.create(
      [{ user: o.user, text: "Refund " + status.toLowerCase() }],
      { session },
    );
  });
  res.sendStatus(204);
});
services.get("/reports/orders.csv", allow("admin"), async (_req, res) => {
  const rows = await Order.find()
    .select("_id status currency total createdAt")
    .sort("-createdAt")
    .limit(10000);
  res
    .attachment("orders.csv")
    .send(
      [
        "id,status,total_paise,created_at,currency",
        ...rows.map((r) =>
          [
            r._id,
            r.status,
            r.total,
            r.createdAt.toISOString(),
            r.currency || "INR",
          ].join(","),
        ),
      ].join("\r\n"),
    );
});
services.get("/audit", allow("admin"), async (_req, res) =>
  res.json({ data: await Audit.find().sort("-createdAt").limit(100) }),
);
services.get("/reviews/:product", async (req, res) =>
  res.json({
    data: await Review.find({ product: id.parse(req.params.product) })
      .select("rating body createdAt")
      .limit(50),
  }),
);
services.post("/coupons", allow("admin"), async (req, res) =>
  res.status(201).json({
    data: await Coupon.create(
      z
        .object({
          code: z.string().regex(/^[A-Z0-9]{3,20}$/),
          percent: z.number().int().min(1).max(100),
          minimum: z.number().int().nonnegative(),
        })
        .parse(req.body),
    ),
  }),
);
services.get("/calls/:room", async (req, res) => {
  const room = String(req.params.room);
  await membership(room, res.locals.user);
  const { Call } = await import("./models.js");
  res.json({ data: await Call.find({ room }).sort("-createdAt").limit(30) });
});
services.post("/notifications/read", async (_req, res) => {
  await Notice.updateMany({ user: res.locals.user._id }, { read: true });
  res.sendStatus(204);
});
services.post("/push", async (req, res) => {
  const token = z.string().min(20).max(4096).parse(req.body.token);
  await User.updateMany(
    { _id: { $ne: res.locals.user._id }, pushTokens: token },
    { $pull: { pushTokens: token } },
  );
  await User.updateOne(
    { _id: res.locals.user._id },
    { $addToSet: { pushTokens: token } },
  );
  res.sendStatus(204);
});
services.post(
  "/products/:id/image",
  allow("admin"),
  productUpload,
  async (req, res) => {
    const p = await Product.findById(id.parse(req.params.id));
    if (!p) fail(404, "Product missing.");
    if (!req.file) fail(422, "Image required.");
    const bytes = await preparePhoto(req.file);
    if (!process.env.CLOUDINARY_API_KEY) {
      const image = await mongoose.connection.transaction(async (session) => {
        const url = await storePhoto(bytes, session);
        const result = await Product.updateOne(
          { _id: p._id },
          { $set: { image: url } },
          { session },
        );
        if (!result.matchedCount) fail(404, "Product missing.");
        return url;
      });
      res.json({ data: image });
      return;
    }
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
    });
    const image = await cloudinary.uploader.upload(
      "data:image/webp;base64," + bytes.toString("base64"),
      { folder: "fresh-shope/products", resource_type: "image" },
    );
    p.image = image.secure_url;
    await p.save();
    res.json({ data: p.image });
  },
);
export async function background(io: Server) {
  if (!process.env.REDIS_URL) return { redis: null, close: async () => {} };
  const redis = new Redis(process.env.REDIS_URL, {
    maxRetriesPerRequest: null,
  });
  const sub = redis.duplicate();
  io.adapter(createAdapter(redis, sub));
  const queue = new Queue("market-notices", {
    connection: redis,
    defaultJobOptions: {
      attempts: 4,
      backoff: { type: "exponential", delay: 2000 },
      removeOnComplete: 1000,
      removeOnFail: 1000,
    },
  });
  const worker = new Worker(
    "market-notices",
    async (job) => {
      const notice = await Notice.findById(job.data.id);
      if (!notice) return;
      const u = await User.findById(notice.user).select("+pushTokens");
      if (!u) return;
      if (job.name === "email" && process.env.SMTP_HOST)
        await nodemailer
          .createTransport({
            host: process.env.SMTP_HOST,
            port: Number(process.env.SMTP_PORT || 587),
            auth: process.env.SMTP_USER
              ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
              : undefined,
          })
          .sendMail({
            from: process.env.SMTP_FROM,
            to: u.email,
            subject: "Fresh Shope order update",
            text: notice.text,
          });
      if (
        job.name === "push" &&
        process.env.FIREBASE_PROJECT_ID &&
        u.pushTokens?.length
      ) {
        const fb = await import("firebase-admin/app");
        if (!fb.getApps().length)
          fb.initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID });
        const { getMessaging } = await import("firebase-admin/messaging");
        await getMessaging().sendEachForMulticast({
          tokens: u.pushTokens,
          notification: {
            title: "Fresh Shope",
            body: "Your market account has an update.",
          },
        });
      }
    },
    { connection: redis },
  );
  const watch = Notice.watch([{ $match: { operationType: "insert" } }]);
  watch.on("change", async (e: any) => {
    for (const name of ["email", "push"])
      await queue
        .add(
          name,
          { id: e.documentKey._id.toString() },
          { jobId: name + "-" + e.documentKey._id },
        )
        .catch(() => console.error("Notification enqueue deferred"));
  });
  const geo = Location.watch([], { fullDocument: "updateLookup" });
  geo.on("change", (e: any) => {
    if (e.fullDocument)
      void redis
        .set(
          "geo:" + e.fullDocument.order,
          JSON.stringify(e.fullDocument),
          "EX",
          90,
        )
        .catch(() => {});
    // Latest entries expire after 90 seconds. Reads also require a matching active assignment and timestamp.
  });
  if (prod && !process.env.SMTP_HOST)
    console.warn("Transactional email unavailable");
  return {
    redis,
    close: async () => {
      await Promise.all([
        watch.close(),
        geo.close(),
        worker.close(),
        queue.close(),
      ]);
      await Promise.all([sub.quit(), redis.quit()]);
    },
  };
}
