import { reportingNpr } from "./nepal.js";
import { blocked } from "./management.js";
import mongoose from "mongoose";
import { Router } from "express";
import { z } from "zod";
import { auth, allow, fail, profile } from "./auth.js";
import {
  User,
  Token,
  Ticket,
  Order,
  Product,
  Notice,
  Batch,
  Refund,
  Audit,
  Message,
  Location,
} from "./models.js";
import { id, stockRows } from "./catalog.js";
import { active, gatewayMode } from "./orders.js";
import { prod } from "./config.js";
import { mailProvider } from "./mail.js";
export async function members(room: string) {
  const [kind, key] = room.split(":");
  if (!id.safeParse(key).success) fail(404, "Conversation unavailable.");
  if (kind === "ticket") {
    const t = await Ticket.findOne({ _id: key, status: "OPEN" });
    if (t) return [String(t.user), String(t.agent || "")].filter(Boolean);
  }
  if (kind === "service" || kind === "packing") {
    const o=await Order.findOne({_id:key,status:{$in:active}});const peer=kind==="service"?o?.user:o?.packer;
    if(o?.dispatcher && peer && String(peer)!==String(o.dispatcher))return [String(peer),String(o.dispatcher)];
  }
  if (kind === "dispatch") {
    const o = await Order.findOne({ _id: key, status: { $in: active } });
    if (o?.dispatcher) return [String(o.partner), String(o.dispatcher)];
  }
  if (kind === "order") {
    const o = await Order.findOne({ _id: key, status: { $in: active } });
    if (o) return [String(o.user), String(o.partner)];
  }
  fail(403, "Conversation closed.");
}
export async function membership(room: string, u: any) {
  if (await blocked(room)) fail(403, "Conversation blocked.");
  const list = await members(room);
  if (!list.includes(String(u._id))) fail(403, "Conversation unavailable.");
  return list;
}
export const ops = Router();
ops.use(auth);
ops.get(
  "/active-deliveries",
  allow("admin", "warehouse","dispatch"),
  async (_req, res) => {
    const orders = await Order.find({ status: { $in: active } })
      .select(
        "status slotLabel partner store slotEnd estimatedArrival +deliveryIssue",
      )
      .sort("-updatedAt")
      .lean<{
        _id: mongoose.Types.ObjectId;
        status: string;
        slotLabel?: string;
        partner?: mongoose.Types.ObjectId;
        store?: string;
        estimatedArrival?: Date;
        deliveryIssue?: string;
        slotEnd?: Date;
      }[]>();
    const points = await Location.find({
      order: { $in: orders.map((o) => o._id) },
    })
      .select("order point accuracy at simulated")
      .lean<{ order: mongoose.Types.ObjectId }[]>();
    const locations = new Map(points.map((p) => [String(p.order), p]));
    res.json({
      data: orders.map((o) => ({
        id: o._id,
        status: o.status,
        slot: o.slotLabel,
        store: o.store || "market",
        partner: o.partner,
        eta: o.estimatedArrival,
        issue: o.deliveryIssue,
        delayed:
          o.slotEnd &&
          Math.max(Date.now(), new Date(o.estimatedArrival || 0).getTime()) >
            new Date(o.slotEnd).getTime(),
        location: locations.get(String(o._id)) ?? null,
      })),
    });
  },
);
ops.put("/delivery-issues/:id", allow("admin","dispatch"), async (req, res) => {
  const issue = z.string().trim().max(400).parse(req.body.issue);
  const r = await Order.updateOne(
    { _id: id.parse(req.params.id), status: { $in: active } },
    { $set: { deliveryIssue: issue } },
  );
  if (!r.matchedCount) fail(409, "Delivery is no longer active.");
  res.sendStatus(204);
});
ops.get("/sales-mix", allow("admin"), async (_req, res) => {
  const [data] = await Order.aggregate([
    { $match: { paid: true, status: "DELIVERED" } },
    { $unwind: "$items" },
    {
      $lookup: {
        from: Product.collection.name,
        localField: "items.product",
        foreignField: "_id",
        as: "sku",
      },
    },
    {
      $set: {
        category: {
          $ifNull: [
            "$items.category",
            { $ifNull: [{ $first: "$sku.category" }, "Uncategorized"] },
          ],
        },
        gross: { $multiply: ["$items.qty", reportingNpr("$items.price")] },
      },
    },
    {
      $facet: {
        departments: [
          {
            $group: {
              _id: "$category",
              units: { $sum: "$items.qty" },
              gross: { $sum: "$gross" },
            },
          },
          { $sort: { gross: -1, _id: 1 } },
        ],
        products: [
          {
            $group: {
              _id: "$items.product",
              name: { $last: "$items.name" },
              units: { $sum: "$items.qty" },
              gross: { $sum: "$gross" },
            },
          },
          { $sort: { units: -1, _id: 1 } },
          { $limit: 10 },
        ],
      },
    },
  ]);
  res.json({ data });
});
ops.get("/me", (_req, res) => res.json({ data: profile(res.locals.user) }));
ops.patch("/me", async (req, res) =>
  res.json({
    data: profile(
      await User.findByIdAndUpdate(
        res.locals.user._id,
        z
          .object({
            name: z.string().min(2).max(80),
            promo: z.boolean().optional(),
          })
          .parse(req.body),
        { returnDocument: "after" },
      ),
    ),
  }),
);
ops.get("/integrations", (_req, res) =>
  res.json({
    data: {
      payments: gatewayMode()
        ? "Razorpay " + gatewayMode()
        : prod
          ? "COD only"
          : "COD + labeled simulation",
      email: mailProvider()
        ? mailProvider() + " configured"
        : "Email disabled",
      assistant: process.env.AI_API_KEY
        ? "Provider configured"
        : "Catalog search fallback",
      routing: process.env.ROUTING_API_URL
        ? "Road routing configured"
        : "No routing provider",
      geocoding: process.env.GEOCODING_API_URL ? "Address lookup configured" : "Manual address entry",
      turn: process.env.TURN_SECRET
        ? "TURN configured"
        : "Direct connections only",
    },
  }),
);
ops.get("/tickets", async (_req, res) => {
  const u = res.locals.user;
  const filter = ["support", "admin"].includes(u.role)
    ? { $or: [{ agent: null }, { agent: u._id }] }
    : { user: u._id };
  res.json({
    data: await Ticket.find(filter)
      .select(u.role === "customer" ? "-notes" : "")
      .sort("-createdAt")
      .limit(100),
  });
});
ops.post("/tickets", async (req, res) =>
  res.status(201).json({
    data: await Ticket.create({
      ...z
        .object({
          subject: z.string().min(3).max(120),
          body: z.string().min(4).max(2000),
        })
        .parse(req.body),
      user: res.locals.user._id,
      status: "OPEN",
      priority: "normal",
    }),
  }),
);
ops.patch("/tickets/:id", allow("support", "admin"), async (req, res) => {
  const v = z
    .object({
      status: z.enum(["OPEN", "RESOLVED"]),
      priority: z.enum(["normal", "urgent"]).default("normal"),
      note: z.string().max(1000).optional(),
    })
    .parse(req.body);
  const t = await Ticket.findOneAndUpdate(
    {
      _id: id.parse(req.params.id),
      $or: [{ agent: null }, { agent: res.locals.user._id }],
    },
    {
      $set: {
        status: v.status,
        priority: v.priority,
        agent: res.locals.user._id,
      },
      ...(v.note ? { $push: { notes: v.note } } : {}),
    },
    { returnDocument: "after" },
  );
  if (!t) fail(409, "Ticket already assigned.");
  await Notice.create({
    user: t.user,
    text: "Support ticket updated: " + t.subject,
  });
  res.json({ data: t });
});
ops.get("/conversations/:room/messages", async (req, res) => {
  const room = String(req.params.room);
  await membership(room, res.locals.user);
  const before = req.query.before ? id.parse(req.query.before) : undefined;
  res.json({
    data: (
      await Message.find({ room, ...(before ? { _id: { $lt: before } } : {}) })
        .sort("-_id")
        .limit(50)
    ).reverse(),
  });
});
ops.get("/tracking/:id", async (req, res) => {
  const u = res.locals.user;
  const o = await Order.findOne({
    _id: id.parse(req.params.id),
    status: { $in: active },
  });
  if (
    !o ||
    (!["admin", "warehouse","dispatch"].includes(u.role) &&
      ![String(o.user), String(o.partner)].includes(String(u._id)))
  )
    fail(403, "Tracking unavailable.");
  const cache = req.app.get("deliveryCache");
  if (cache?.status === "ready" && o.lastLocationUpdate) {
    try {
      const value = JSON.parse((await cache.get("geo:" + o._id)) || "null");
      if (
        value &&
        value.partner === String(o.partner) &&
        value.order === String(o._id) &&
        Date.parse(value.at) === o.lastLocationUpdate.getTime()
      ) {
        res.json({ data: value });
        return;
      }
    } catch {
      /* MongoDB is authoritative when the cache is unavailable. */
    }
  }
  res.json({ data: await Location.findOne({ order: o._id }) });
});
ops.get("/analytics", allow("admin", "warehouse"), async (req, res) => {
  const store=z.string().min(1).max(80).default("market").parse(req.query.store);
  const [sales, customers, orders, deliveries, items, refunds] =
    await Promise.all([
      Order.aggregate([
        { $match: { paid: true, status: "DELIVERED" } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
            value: { $sum: reportingNpr("$total") },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      User.countDocuments({ role: "customer" }),
      Order.countDocuments(),
      Order.countDocuments({ status: { $in: active } }),
      stockRows(await Product.find({ active: true }),store),
      Refund.countDocuments({ status: "REQUESTED" }),
    ]);
  res.json({
    data: {
      sales,
      customers,
      orders,
      deliveries,
      lowStock: items.filter((p) => p.stock < 10),
      revenue: sales.reduce((a, r) => a + r.value, 0),
      refunds,
      expiring: await Batch.countDocuments({
        store,
        qty: { $gt: 0 },
        expires: { $lte: new Date(Date.now() + 3 * 86400000) },
      }),
    },
  });
});
ops.get("/staff", allow("admin"), async (req, res) => {
  const { q, page } = z.object({
    q: z.string().trim().max(254).default(""),
    page: z.coerce.number().int().min(1).max(100000).default(1),
  }).parse(req.query);
  const match = q ? {
    $or: [
      { email: q.toLowerCase() },
      { name: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
    ],
  } : {};
  const limit = 100;
  const rows = await User.find(match).sort({name: 1, _id: 1})
    .skip((page - 1) * limit).limit(limit + 1);
  res.json({
    data: rows.slice(0, limit).map(u => ({
      ...profile(u),
      email: u.email ? u.email[0] + "***@" + u.email.split("@").pop() : "",
    })),
    meta: {page, hasMore: rows.length > limit},
  });
});
ops.patch("/staff/:id", allow("admin"), async (req, res) => {
  const roles = z.enum(["customer", "admin", "warehouse", "dispatch", "support", "delivery"]);
  const { role, previousRole } = z.object({role:roles,previousRole:roles.optional()}).parse(req.body);
  const target = id.parse(req.params.id).toLowerCase();
  if (target === String(res.locals.user._id))
    fail(409, "Use another administrator to update this account.");
  const changed = await mongoose.connection.transaction(async session => {
    const account = await User.findById(target).session(session);
    if (!account) fail(404, "Account unavailable.");
    if (previousRole && previousRole !== account.role)
      fail(409, "This role has changed. Refresh the account list and try again.");
    if (account.role === role) return false;
    if (account.role === "delivery" &&
      await Order.exists({partner: target, status: {$in:active}}).session(session))
      fail(409, "Reassign or finish this partner's active deliveries first.");
    const previous = account.role;
    account.role = role;
    if (previous === "delivery" || role === "delivery") account.online = false;
    await account.save({session});
    await Token.deleteMany({user: target, kind:"session"}, {session});
    await Audit.create([{
      actor: res.locals.user._id,
      target,
      action: "Role changed from " + previous + " to " + role,
    }], {session});
    return true;
  });
  if (changed) req.app.get("deliverySocket")?.in("user:" + target).disconnectSockets(true);
  res.sendStatus(204);
});
ops.post("/assistant", async (req, res) => {
  const q = z.string().trim().min(1).max(300).parse(req.body.question);
  if (/my order/i.test(q)) {
    const o = await Order.findOne({ user: res.locals.user._id }).sort(
      "-createdAt",
    );
    res.json({
      data: {
        mode: "Order lookup",
        answer: o
          ? "Your latest order is " +
            o.status.toLowerCase().replaceAll("_", " ") +
            "."
          : "You have no orders yet.",
      },
    });
    return;
  }
  const store = z.string().min(1).max(80).default("market").parse(req.body.store);
  const products = await stockRows(await Product.find({ active: true }), store);
  const words = q
    .toLowerCase()
    .split(/\W+/)
    .filter((x) => x.length > 2);
  const hits = products
    .filter(
      (p) =>
        p.stock > 0 &&
        words.some((w) =>
          (p.name + " " + p.category).toLowerCase().includes(w),
        ),
    )
    .slice(0, 5);
  let answer = /deliver|postcod/i.test(q)
    ? "We serve Kathmandu, Lalitpur and Bhaktapur city addresses. Choose an available slot at checkout."
    : /refund|return/i.test(q)
      ? "Open a delivered order and submit a return request for review."
      : hits.length
        ? "Available from the market: " +
          hits
            .map((p) => p.name + " (रु " + p.price / 100 + " / " + p.unit + ")")
            .join(", ") +
          "."
        : "Search by product or category, ask about delivery, or open a support ticket.";
  let mode = "Catalog & FAQ fallback";
  if (
    process.env.AI_API_KEY &&
    process.env.AI_API_URL &&
    process.env.AI_MODEL &&
    /recipe|ingredient/i.test(q)
  ) {
    try {
      const response = await fetch(process.env.AI_API_URL, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + process.env.AI_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: process.env.AI_MODEL,
          messages: [
            {
              role: "system",
              content:
                "Suggest a simple recipe using only the supplied grocery names. Do not claim prices, stock, allergens, health effects or order information.",
            },
            {
              role: "user",
              content: JSON.stringify({
                request: q,
                groceries: hits.map((p) => p.name),
              }),
            },
          ],
        }),
        signal: AbortSignal.timeout(8000),
      });
      const data: any = await response.json();
      if (
        response.ok &&
        typeof data.choices?.[0]?.message?.content === "string"
      ) {
        answer = data.choices[0].message.content;
        mode = "AI recipe suggestion";
      }
    } catch {
      /* Catalog fallback remains available. */
    }
  }
  res.json({ data: { mode, answer, products: hits } });
});
