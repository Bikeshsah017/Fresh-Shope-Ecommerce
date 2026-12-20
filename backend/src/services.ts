import { Router } from "express";
import { z } from "zod";
import { Redis } from "ioredis";
import { Queue, Worker } from "bullmq";
import nodemailer from "nodemailer";
import { createAdapter } from "@socket.io/redis-adapter";
import type { Server } from "socket.io";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { v2 as cloudinary } from "cloudinary";
import rateLimit from "express-rate-limit";
import { auth, allow, fail } from "./auth.js";
import { id } from "./catalog.js";
import { active, totals, gateway } from "./orders.js";
import {
  Order,
  Store,
  Basket,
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
  let subtotal = 0;
  for (const l of b?.lines || []) {
    const p = await Product.findOne({ _id: l.product, active: true });
    if (!p) fail(409, "Product unavailable.");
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
      (!["warehouse", "admin"].includes(u.role) &&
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
    const start = sample?.point.coordinates || store.point.coordinates;
    const path =
      process.env.ROUTING_API_URL.replace(/\/$/, "") +
      "/route/v1/driving/" +
      start.join(",") +
      ";" +
      order.address.lng +
      "," +
      order.address.lat +
      "?overview=full&geometries=geojson";
    const r = await fetch(path, { signal: AbortSignal.timeout(6000) });
    const v: any = await r.json();
    if (!r.ok || v.code !== "Ok") fail(503, "Road routing unavailable.");
    const { distance, duration, geometry } = v.routes[0];
    res.json({ data: { distance, duration, geometry } });
  },
);
services.get("/payments", async (_req, res) =>
  res.json({
    data: await Order.find({ user: res.locals.user._id })
      .select("method currency total paid status paymentId createdAt")
      .sort("-createdAt"),
  }),
);
services.get("/refunds", async (_req, res) =>
  res.json({
    data: await Refund.find(
      res.locals.user.role === "admin" ? {} : { user: res.locals.user._id },
    ).sort("-createdAt"),
  }),
);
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
          [r._id, r.status, r.total, r.createdAt.toISOString(), r.currency || "INR"].join(","),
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
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
});
services.post(
  "/products/:id/image",
  allow("admin"),
  upload.single("image"),
  async (req, res) => {
    const p = await Product.findById(id.parse(req.params.id));
    if (!p) fail(404, "Product missing.");
    if (!req.file) fail(422, "Image required.");
    const type = await fileTypeFromBuffer(req.file.buffer);
    if (!type || !["image/jpeg", "image/png", "image/webp"].includes(type.mime))
      fail(422, "Unsupported image file.");
    if (!process.env.CLOUDINARY_API_KEY)
      fail(503, "Image storage unavailable.");
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
    });
    const image = await cloudinary.uploader.upload(
      "data:" + type.mime + ";base64," + req.file.buffer.toString("base64"),
      { folder: "fresh-shope/products", resource_type: "image" },
    );
    p.image = image.secure_url;
    await p.save();
    res.json({ data: p.image });
  },
);
export async function background(io: Server) {
  if (!process.env.REDIS_URL) return { close: async () => {} };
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
    else if (e.documentKey)
      void redis.del("geo:" + e.documentKey._id).catch(() => {});
  });
  if (prod && !process.env.SMTP_HOST)
    console.warn("Transactional email unavailable");
  return {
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
