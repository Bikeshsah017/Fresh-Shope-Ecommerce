import flow from "../../shared/orderFlow.json" with { type: "json" };
import { postcodePattern, reportingNpr } from "./nepal.js";
import { Router } from "express";
import { z } from "zod";
import mongoose from "mongoose";
import { auth, allow, fail } from "./auth.js";
import { id } from "./catalog.js";
import {
  Product,
  Review,
  Store,
  Slot,
  Order,
  Notice,
  User,
  Audit,
  Basket,
  Ticket,
  Call,
  Location,
  Message,
} from "./models.js";
const schema = mongoose.Schema;
const Block = mongoose.model(
  "ConversationBlock",
  new schema(
    { room: String, user: schema.Types.ObjectId },
    { timestamps: true },
  ).index({ room: 1, user: 1 }, { unique: true }),
);
export async function blocked(room: string) {
  return !!(await Block.exists({ room }));
}
export const manage = Router();
manage.use(auth);
async function participants(room: string, user: any) {
  const { members } = await import("./operations.js");
  const list = await members(room);
  if (!list.includes(String(user._id))) fail(403, "Conversation unavailable.");
  return list;
}
manage.get("/conversations/:room/block", async (req, res) => {
  const room = String(req.params.room);
  await participants(room, res.locals.user);
  const blocks = await Block.find({ room }).select("user");
  res.json({
    data: {
      blocked: blocks.length > 0,
      mine: blocks.some(
        (block) => String(block.user) === String(res.locals.user._id),
      ),
    },
  });
});
manage.post("/conversations/:room/block", async (req, res) => {
  const room = String(req.params.room);
  const list = await participants(room, res.locals.user);
  await Block.updateOne(
    { room, user: res.locals.user._id },
    { $setOnInsert: { room } },
    { upsert: true },
  );
  await Call.updateMany(
    { room, status: { $in: ["ringing", "active"] } },
    { status: "ended", ended: new Date() },
  );
  for (const peer of list)
    req.app
      .get("deliverySocket")
      .to("user:" + peer)
      .emit("room:access", { room });
  res.sendStatus(204);
});
manage.delete("/conversations/:room/block", async (req, res) => {
  const room = String(req.params.room);
  const list = await participants(room, res.locals.user);
  const result = await Block.deleteOne({ room, user: res.locals.user._id });
  if (!result.deletedCount) fail(403, "You can only remove your own block.");
  for (const peer of list)
    req.app
      .get("deliverySocket")
      .to("user:" + peer)
      .emit("room:access", { room });
  res.sendStatus(204);
});
manage.post("/conversations/:room/report", async (req, res) => {
  const { membership } = await import("./operations.js");
  const room = String(req.params.room);
  await membership(room, res.locals.user);
  const body = z.string().min(4).max(1500).parse(req.body.reason);
  res.status(201).json({
    data: await Ticket.create({
      user: res.locals.user._id,
      subject: "Conversation report " + room,
      body,
      status: "OPEN",
      priority: "urgent",
    }),
  });
});
manage.get("/conversations/unread", async (_req, res) => {
  const user = res.locals.user._id;
  const [orders, tickets] = await Promise.all([
    Order.find({
      $or: [{ user }, { partner: user }],
      status: { $in: flow.active },
    }).select("_id"),
    Ticket.find({ $or: [{ user }, { agent: user }], status: "OPEN" }).select(
      "_id",
    ),
  ]);
  const rooms = [
    ...orders.map((o) => "order:" + o._id),
    ...tickets.map((t) => "ticket:" + t._id),
  ];
  res.json({
    data: await Message.countDocuments({
      room: { $in: rooms },
      sender: { $ne: user },
      readBy: { $ne: String(user) },
    }),
  });
});
manage.post("/orders/:id/reorder", async (req, res) => {
  const o = await Order.findOne({
    _id: id.parse(req.params.id),
    user: res.locals.user._id,
  });
  if (!o) fail(404, "Order unavailable.");
  await mongoose.connection.transaction(async (session) => {
    const b = await Basket.findOneAndUpdate(
      { user: o.user },
      { $setOnInsert: { user: o.user } },
      { returnDocument: "after", upsert: true, session },
    );
    const map = new Map<string, number>(
      b.lines.map((l: any) => [String(l.product), l.qty]),
    );
    for (const i of o.items) {
      if (
        !(await Product.exists({ _id: i.product, active: true }).session(
          session,
        ))
      )
        continue;
      const key = String(i.product);
      map.set(key, Math.min(99, (map.get(key) || 0) + i.qty));
    }
    b.lines = Array.from(map, ([product, qty]) => ({ product, qty }));
    await b.save({ session });
  });
  res.sendStatus(204);
});
manage.post("/orders/:id/assignment", allow("delivery"), async (req, res) => {
  const accept = z.boolean().parse(req.body.accept);
  await mongoose.connection.transaction(async (session) => {
    const o = await Order.findOne({
      _id: id.parse(req.params.id),
      partner: res.locals.user._id,
      status: "PARTNER_ASSIGNED",
      accepted: { $ne: true },
    }).session(session);
    if (!o) fail(409, "Assignment unavailable.");
    if (!accept) {
      await Location.deleteOne({ order: o._id }, { session });
      o.estimatedArrival = undefined;
      o.distanceRemaining = undefined;
      o.lastLocationUpdate = undefined;
      o.status = "PACKED";
      o.partner = undefined;
      o.timeline.push({
        status: "PACKED",
        at: new Date(),
        actor: res.locals.user._id,
      });
    }
    o.accepted = accept;
    await o.save({ session });
    await Notice.create(
      [
        {
          user: o.user,
          text: accept
            ? "Your delivery partner accepted the assignment."
            : "A new delivery partner will be assigned.",
        },
      ],
      { session },
    );
  });
  res.sendStatus(204);
});
manage.get("/earnings", allow("delivery"), async (_req, res) => {
  const count = await Order.countDocuments({
    partner: res.locals.user._id,
    status: "DELIVERED",
  });
  res.json({
    data: {
      completed: count,
      earnings: count * Number(process.env.DELIVERY_PAY_PAISE || 4640),
    },
  });
});
manage.get("/history/calls", async (_req, res) =>
  res.json({
    data: await Call.find({
      $or: [
        { caller: res.locals.user._id },
        { recipient: res.locals.user._id },
      ],
    })
      .sort("-createdAt")
      .limit(50),
  }),
);
manage.get("/loyalty", async (_req, res) => {
  const rows = await Order.aggregate([
    { $match: { user: res.locals.user._id, status: "DELIVERED", paid: true } },
    { $group: { _id: null, total: { $sum: reportingNpr("$total") } } },
  ]);
  res.json({
    data: {
      points: Math.floor((rows[0]?.total || 0) / 16000),
      referralCode: String(res.locals.user._id).slice(-10).toUpperCase(),
    },
  });
});
manage.get("/forecast", allow("admin"), async (_req, res) => {
  const days = 28;
  const rows = await Order.aggregate([
    {
      $match: {
        status: "DELIVERED",
        createdAt: { $gte: new Date(Date.now() - days * 86400000) },
      },
    },
    { $unwind: "$items" },
    { $group: { _id: "$items.name", units: { $sum: "$items.qty" } } },
    { $sort: { units: -1 } },
    { $limit: 20 },
  ]);
  res.json({
    data: rows.map((r) => ({
      name: r._id,
      last28Days: r.units,
      next7Days: Math.round(r.units / 4),
    })),
  });
});
manage.get("/reviews", allow("admin"), async (_req, res) =>
  res.json({ data: await Review.find().sort("-createdAt").limit(100) }),
);
manage.delete("/reviews/:id", allow("admin"), async (req, res) => {
  await Review.deleteOne({ _id: id.parse(req.params.id) });
  await Audit.create({
    actor: res.locals.user._id,
    action: "Review removed",
    target: req.params.id,
  });
  res.sendStatus(204);
});
manage.put("/stores/:code", allow("admin"), async (req, res) => {
  const v = z
    .object({
      name: z.string().min(2).max(80),
      postcodes: z.array(z.string().regex(postcodePattern)).min(1).max(100),
    })
    .parse(req.body);
  res.json({
    data: await Store.findOneAndUpdate(
      { code: z.literal("market").parse(req.params.code) },
      v,
      { returnDocument: "after" },
    ),
  });
});
manage.post("/slots", allow("admin", "warehouse"), async (req, res) =>
  res.status(201).json({
    data: await Slot.create({
      ...z
        .object({
          start: z.coerce.date().min(new Date()),
          label: z.string().min(3).max(80),
          capacity: z.number().int().positive().max(500),
        })
        .parse(req.body),
      store: "market",
    }),
  }),
);
manage.get("/overview/customers", allow("admin"), async (_req, res) =>
  res.json({
    data: await User.find({ role: "customer" })
      .select("name email verified createdAt")
      .limit(100),
  }),
);
