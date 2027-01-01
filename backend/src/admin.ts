import flow from "../../shared/orderFlow.json" with { type: "json" };
import { Router } from "express";
import rateLimit from "express-rate-limit";
import mongoose from "mongoose";
import argon2 from "argon2";
import PDFDocument from "pdfkit";
import { z } from "zod";
import { auth, allow, fail } from "./auth.js";
import { id, stockRows } from "./catalog.js";
import { active, captured, gateway, checkGatewayMode } from "./orders.js";
import { reportingNpr } from "./nepal.js";
import {
  Order,
  Address,
  Product,
  User,
  Batch,
  Ticket,
  Audit,
  Refund,
  Notice,
  Store,
  Token,
  Message,
} from "./models.js";

export const administration = Router();
administration.use(
  auth,
  allow("admin"),
  rateLimit({ windowMs: 60000, limit: 240 }),
);
const oid = (s: string) => new mongoose.Types.ObjectId(id.parse(s));
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const page = z.coerce.number().int().min(1).max(100000).default(1);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (s) =>
      Number.isFinite(Date.parse(s)) &&
      new Date(Date.parse(s)).toISOString().startsWith(s),
  );
const range = z
  .object({ from: date.optional(), to: date.optional() })
  .refine((v) => !v.from || !v.to || v.from <= v.to, "Invalid date range");
function windowFilter(query: unknown) {
  const { from, to } = range.parse(query);
  return from || to
    ? {
        createdAt: {
          ...(from ? { $gte: new Date(from + "T00:00:00+05:45") } : {}),
          ...(to
            ? { $lt: new Date(Date.parse(to + "T00:00:00+05:45") + 86400000) }
            : {}),
        },
      }
    : {};
}
const mask = (email?: string) =>
  email ? email.charAt(0) + "***@" + email.split("@").pop() : null;
const maskedPhone = (p?: string) => (p ? "•••• " + p.slice(-3) : null);
const lookup = (field: string, name: string) => ({
  $lookup: {
    from: User.collection.name,
    localField: field,
    foreignField: "_id",
    pipeline: [{ $project: { name: 1 } }],
    as: name,
  },
});
const orderStatuses = flow.states as [string, ...string[]];
const ordersQuery = z.object({
  page,
  q: z.string().trim().max(100).default(""),
  status: z.enum(orderStatuses).optional(),
  paid: z.enum(["paid", "unpaid"]).optional(),
  store: z.string().max(80).optional(),
  partner: id.optional(),
  customer: id.optional(),
  sort: z.enum(["newest", "oldest", "highest", "lowest"]).default("newest"),
});
function orderStages(raw: unknown) {
  const v = ordersQuery.parse(raw);
  const match: any = { ...windowFilter(raw) };
  if (v.status) match.status = v.status;
  if (v.paid) match.paid = v.paid === "paid";
  if (v.store)
    Object.assign(
      match,
      v.store === "market"
        ? { $or: [{ store: "market" }, { store: null }] }
        : { store: v.store },
    );
  if (v.customer) match.user = oid(v.customer);
  if (v.partner) match.partner = oid(v.partner);
  const steps: any[] = [
    { $match: match },
    lookup("user", "buyer"),
    lookup("partner", "courier"),
    {
      $lookup: {
        from: Refund.collection.name,
        localField: "_id",
        foreignField: "order",
        pipeline: [{ $project: { status: 1 } }],
        as: "refunds",
      },
    },
    {
      $project: {
        ref: { $toString: "$_id" },
        customer: "$user",
        name: { $first: "$buyer.name" },
        partnerName: { $first: "$courier.name" },
        partner: 1,
        status: 1,
        paid: 1,
        total: 1,
        npr: reportingNpr("$total"),
        currency: { $ifNull: ["$currency", "INR"] },
        method: 1,
        paymentId: 1,
        paidAt: 1,
        refund: { $first: "$refunds.status" },
        createdAt: 1,
        store: { $ifNull: ["$store", "market"] },
        estimatedArrival: 1,
        units: { $sum: "$items.qty" },
      },
    },
  ];
  if (v.q) {
    const rx = new RegExp(escaped(v.q.replace(/^#/, "")), "i");
    steps.push({
      $match: { $or: [{ ref: rx }, { name: rx }, { partnerName: rx }] },
    });
  }
  steps.push({
    $sort: {
      [["highest", "lowest"].includes(v.sort) ? "npr" : "createdAt"]: [
        "oldest",
        "lowest",
      ].includes(v.sort)
        ? 1
        : -1,
      _id: 1,
    },
  });
  return { v, steps };
}
async function paginate(model: any, stages: any[], n: number) {
  const [r] = await model.aggregate([
    ...stages,
    {
      $facet: {
        rows: [{ $skip: (n - 1) * 20 }, { $limit: 20 }],
        count: [{ $count: "total" }],
      },
    },
  ]);
  return { rows: r.rows, total: r.count[0]?.total || 0, page: n };
}
administration.get(["/orders", "/payments"], async (req, res) => {
  const { v, steps } = orderStages(req.query);
  res.json({ data: await paginate(Order, steps, v.page) });
});
const delivered = {
  $and: [{ $eq: ["$status", "DELIVERED"] }, { $eq: ["$paid", true] }],
};
async function dashboard(raw: any) {
  const unit = z
    .enum(["day", "week", "month", "year"])
    .default("day")
    .parse(raw.interval);
  const startToday = new Date(
    Math.floor((Date.now() + 20700000) / 86400000) * 86400000 - 20700000,
  );
  const [groups, customers, partners, stock, refunds, today, recent, expiring] =
    await Promise.all([
      Order.aggregate([
        { $match: windowFilter(raw) },
        {
          $facet: {
            deliveryPerformance: [
              {
                $match: {
                  trackingCompletedAt: { $type: "date" },
                  slotEnd: { $type: "date" },
                  "timeline.status": "DELIVERED",
                },
              },
              {
                $group: {
                  _id: {
                    $cond: [
                      { $lte: ["$trackingCompletedAt", "$slotEnd"] },
                      "Within slot",
                      "Late",
                    ],
                  },
                  count: { $sum: 1 },
                },
              },
            ],
            buyers: [
              { $group: { _id: "$user", orders: { $sum: 1 } } },
              {
                $group: {
                  _id: null,
                  unique: { $sum: 1 },
                  repeat: { $sum: { $cond: [{ $gt: ["$orders", 1] }, 1, 0] } },
                },
              },
            ],
            statuses: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
            trend: [
              {
                $group: {
                  _id: {
                    $dateTrunc: {
                      date: "$createdAt",
                      unit,
                      timezone: "Asia/Kathmandu",
                      ...(unit === "week" ? { startOfWeek: "monday" } : {}),
                    },
                  },
                  orders: { $sum: 1 },
                  revenue: {
                    $sum: { $cond: [delivered, reportingNpr("$total"), 0] },
                  },
                },
              },
              { $sort: { _id: 1 } },
            ],
            methods: [{ $group: { _id: "$method", count: { $sum: 1 } } }],
            categories: [
              { $match: { paid: true, status: "DELIVERED" } },
              { $unwind: "$items" },
              {
                $group: {
                  _id: { $ifNull: ["$items.category", "Uncategorized"] },
                  revenue: {
                    $sum: {
                      $multiply: ["$items.qty", reportingNpr("$items.price")],
                    },
                  },
                },
              },
              { $sort: { revenue: -1 } },
            ],
            products: [
              { $match: { paid: true, status: "DELIVERED" } },
              { $unwind: "$items" },
              { $group: { _id: "$items.name", units: { $sum: "$items.qty" } } },
              { $sort: { units: -1 } },
              { $limit: 10 },
            ],
          },
        },
      ]),
      User.countDocuments({ role: "customer" }),
      User.countDocuments({
        role: "delivery",
        online: true,
        restricted: { $ne: true },
      }),
      Product.aggregate([
        { $match: { active: true } },
        {
          $lookup: {
            from: Batch.collection.name,
            localField: "_id",
            foreignField: "product",
            pipeline: [
              { $match: { expires: { $gt: new Date() } } },
              { $group: { _id: null, qty: { $sum: "$qty" } } },
            ],
            as: "inventory",
          },
        },
        {
          $group: {
            _id: null,
            products: { $sum: 1 },
            low: {
              $sum: {
                $cond: [
                  { $lt: [{ $ifNull: [{ $first: "$inventory.qty" }, 0] }, 10] },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]),
      Refund.countDocuments({ status: { $in: ["REQUESTED", "APPROVED"] } }),
      Order.countDocuments({ createdAt: { $gte: startToday } }),
      Order.find(windowFilter(raw))
        .select("status total currency createdAt")
        .sort("-createdAt")
        .limit(6),
      Batch.countDocuments({
        qty: { $gt: 0 },
        expires: { $gt: new Date(), $lt: new Date(Date.now() + 3 * 86400000) },
      }),
    ]);
  const refundStats = await Refund.aggregate([
    { $match: windowFilter(raw) },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);
  const g = groups[0],
    counts = Object.fromEntries(g.statuses.map((x: any) => [x._id, x.count]));
  const total = g.statuses.reduce((a: number, x: any) => a + x.count, 0);
  return {
    ...g,
    refundStats,
    recent,
    metrics: {
      buyers: g.buyers[0]?.unique || 0,
      repeat: g.buyers[0]?.repeat || 0,
      orders: total,
      today,
      pending: counts.PENDING_PAYMENT || 0,
      confirmed: counts.CONFIRMED || 0,
      active: active.reduce((a, k) => a + (counts[k] || 0), 0),
      delivered: counts.DELIVERED || 0,
      cancelled: counts.CANCELLED || 0,
      customers,
      partners,
      products: stock[0]?.products || 0,
      low: stock[0]?.low || 0,
      expiring,
      refunds,
      revenue: g.trend.reduce((a: number, x: any) => a + x.revenue, 0),
      completion: total
        ? Math.round((100 * (counts.DELIVERED || 0)) / total)
        : 0,
    },
  };
}
administration.get(["/dashboard", "/analytics"], async (req, res) =>
  res.json({ data: await dashboard(req.query) }),
);
administration.get("/reports", async (req, res) => {
  const format = z.enum(["csv", "pdf"]).parse(req.query.format);
  if (format === "csv") {
    const { steps } = orderStages(req.query);
    res
      .attachment("orders.csv")
      .type("text/csv")
      .write("order_id,date,units,currency,total_minor,method,paid,status\r\n");
    const cursor = Order.aggregate(steps).cursor({ batchSize: 100 });
    try {
      for await (const r of cursor) {
        if (res.destroyed) break;
        res.write(
          [
            r._id,
            r.createdAt.toISOString(),
            r.units,
            r.currency,
            r.total,
            r.method,
            r.paid,
            r.status,
          ].join(",") + "\r\n",
        );
      }
    } finally {
      await cursor.close();
    }
    res.end();
    return;
  }
  const a = await dashboard(req.query);
  res.attachment("market-report.pdf").type("application/pdf");
  const pdf = new PDFDocument({ margin: 50 });
  pdf.pipe(res);
  pdf.fontSize(22).text("Fresh Shops | Market report");
  pdf
    .fontSize(10)
    .text(
      "Order dates: " +
        (req.query.from || "first order") +
        " to " +
        (req.query.to || "today") +
        " (Nepal time)",
    )
    .moveDown();
  for (const [k, v] of Object.entries(a.metrics))
    pdf.text(
      k + ": " + (k === "revenue" ? "NPR " + (Number(v) / 100).toFixed(2) : v),
    );
  pdf.moveDown().text("Revenue and orders by period");
  for (const r of a.trend)
    pdf.text(
      new Date(r._id).toLocaleDateString("en-GB", {
        timeZone: "Asia/Kathmandu",
      }) +
        "   " +
        r.orders +
        " orders   NPR " +
        (r.revenue / 100).toFixed(2),
    );
  pdf.end();
});
administration.get("/people-options", async (req, res) => {
  const { role, q } = z
    .object({
      role: z.enum(["customer", "delivery"]),
      q: z.string().trim().max(100).default(""),
    })
    .parse(req.query);
  const names = await User.find({
    role,
    ...(q ? { name: new RegExp(escaped(q), "i") } : {}),
  })
    .select("name")
    .sort("name _id")
    .limit(40);
  res.json({ data: names });
});
const peopleQuery = z.object({
  page,
  q: z.string().trim().max(100).default(""),
});
administration.get(["/customers", "/delivery-partners"], async (req, res) => {
  const { page: n, q } = peopleQuery.parse(req.query),
    partner = req.path === "/delivery-partners",
    key = partner ? "partner" : "user";
  const match: any = { role: partner ? "delivery" : "customer" };
  if (q)
    match.$or = [
      { name: new RegExp(escaped(q), "i") },
      ...(id.safeParse(q).success ? [{ _id: oid(q) }] : []),
    ];
  const stages: any[] = [
    { $match: match },
    { $sort: { createdAt: -1, _id: 1 } },
    {
      $project: {
        name: 1,
        email: 1,
        createdAt: 1,
        online: 1,
        verified: 1,
        restricted: 1,
        businessPhone: 1,
        profileImage: 1,
      },
    },
    {
      $lookup: {
        from: Order.collection.name,
        localField: "_id",
        foreignField: key,
        pipeline: [
          {
            $group: {
              _id: null,
              orders: { $sum: 1 },
              completed: {
                $sum: { $cond: [{ $eq: ["$status", "DELIVERED"] }, 1, 0] },
              },
              active: { $sum: { $cond: [{ $in: ["$status", active] }, 1, 0] } },
              purchases: {
                $sum: { $cond: [delivered, reportingNpr("$total"), 0] },
              },
            },
          },
        ],
        as: "stats",
      },
    },
  ];
  const result = await paginate(User, stages, n);
  res.json({
    data: {
      ...result,
      rows: result.rows.map((u: any) => ({
        ...u,
        email: mask(u.email),
        businessPhone: maskedPhone(u.businessPhone),
        stats: u.stats[0] || {},
        earnings: partner
          ? (u.stats[0]?.completed || 0) *
            Number(process.env.DELIVERY_PAY_PAISE || 4640)
          : undefined,
      })),
    },
  });
});
administration.post("/customers/:id/contact", async (req, res) => {
  const reason = z.string().trim().min(4).max(180).parse(req.body.reason);
  const customer = await User.findOne({
    _id: id.parse(req.params.id),
    role: "customer",
  }).select("email");
  if (!customer) fail(404, "Customer unavailable.");
  const addresses = await Address.find({ user: customer._id })
    .select("label line city postcode")
    .sort("-updatedAt")
    .lean();
  await Audit.create({
    actor: res.locals.user._id,
    target: String(customer._id),
    action: "Customer contact viewed: " + reason,
  });
  res
    .set("Cache-Control", "no-store")
    .json({ data: { email: customer.email, addresses } });
});
administration.get("/customers/:id", async (req, res) => {
  const user = await User.findOne({
    _id: id.parse(req.params.id),
    role: "customer",
  }).select("name email restricted createdAt");
  if (!user) fail(404, "Customer unavailable.");
  const [orders, tickets] = await Promise.all([
    Order.find({ user: user._id })
      .select("createdAt status total currency")
      .sort("-createdAt")
      .limit(20),
    Ticket.find({ user: user._id })
      .select("subject status priority createdAt")
      .sort("-createdAt")
      .limit(20),
  ]);
  res.json({
    data: {
      id: user._id,
      name: user.name,
      email: mask(user.email),
      restricted: !!user.restricted,
      orders,
      tickets,
    },
  });
});
administration.post("/delivery-partners", async (req, res) => {
  const v = z
    .object({
      name: z.string().trim().min(2).max(80),
      email: z.string().email().max(254).toLowerCase(),
      password: z.string().min(12).max(128),
      businessPhone: z
        .string()
        .regex(/^[+\d ()-]{7,24}$/)
        .optional(),
    })
    .parse(req.body);
  const hash = await argon2.hash(v.password);
  const user = await mongoose.connection.transaction(async (session) => {
    const [u] = await User.create(
      [
        {
          name: v.name,
          email: v.email,
          hash,
          role: "delivery",
          businessPhone: v.businessPhone,
          online: false,
        },
      ],
      { session },
    );
    await Audit.create(
      [
        {
          actor: res.locals.user._id,
          action: "Created delivery account",
          target: String(u._id),
        },
      ],
      { session },
    );
    return u;
  });
  res.status(201).json({ data: { id: user._id } });
});
administration.patch("/people/:id", async (req, res) => {
  const v = z
    .union([
      z.object({ restricted: z.boolean() }).strict(),
      z.object({ online: z.boolean() }).strict(),
    ])
    .parse(req.body);
  await mongoose.connection.transaction(async (session) => {
    const target = await User.findOneAndUpdate(
      {
        _id: id.parse(req.params.id),
        role: "restricted" in v ? "customer" : "delivery",
      },
      { $set: v },
      { session },
    );
    if (!target) fail(404, "Account unavailable.");
    if ("restricted" in v && v.restricted)
      await Token.deleteMany(
        { user: target._id, kind: "session" },
        { session },
      );
    await Audit.create(
      [
        {
          actor: res.locals.user._id,
          action: "Account update " + JSON.stringify(v),
          target: String(target._id),
        },
      ],
      { session },
    );
  });
  res.sendStatus(204);
});
administration.get("/orders/:id", async (req, res) => {
  const o = await Order.findById(id.parse(req.params.id)).select("+contact");
  if (!o) fail(404, "Order unavailable.");
  const [buyer, partner, actors, products, refund, store, orderCount] =
    await Promise.all([
      User.findById(o.user).select("name email"),
      o.partner ? User.findById(o.partner).select("name +businessPhone") : null,
      User.find({
        _id: { $in: o.timeline.map((t: any) => t.actor).filter(Boolean) },
      }).select("name"),
      stockRows(
        await Product.find({
          _id: { $in: o.items.map((i: any) => i.product) },
        }),o.store,
      ),
      Refund.findOne({ order: o._id }).select("status"),
      Store.findOne({ code: o.store || "market" }).select("name point"),
      Order.countDocuments({ user: o.user }),
    ]);
  const names = new Map(actors.map((a) => [String(a._id), a.name]));
  res.json({
    data: {
      customerId: buyer?._id,
      name: buyer?.name,
      email: mask(o.contact?.email),
      phone: maskedPhone(o.contact?.phone),
      partnerName: partner?.name,
      businessPhone: maskedPhone(partner?.businessPhone),
      store: store?.name,
      orderCount,
      refund: refund?.status,
      reference: o.paymentId || o.gatewayId,
      verifiedDelivery:
        o.timeline.some((t: any) => t.status === "DELIVERED") &&
        o.timeline.some((t: any) => t.status === "OUT_FOR_DELIVERY"),
      timeline: o.timeline.map((t: any) => ({
        status: t.status,
        at: t.at,
        actor: names.get(String(t.actor)) || "System",
      })),
      products: o.items.map((i: any) => {
        const p = products.find((p) => String(p._id) === String(i.product));
        return {
          image: i.image || p?.image,
          sku: i.sku || p?.sku,
          name: i.name,
          unit: i.unit,
          price: i.price,
          qty: i.qty,
          discount:
            i.original != null
              ? Math.max(0, (i.original - i.price) * i.qty)
              : null,
          stock: p?.stock ?? 0,
        };
      }),
    },
  });
});
administration.post("/orders/:id/contact", async (req, res) => {
  const reason = z.string().trim().min(4).max(180).parse(req.body.reason);
  const o = await Order.findById(id.parse(req.params.id)).select(
    "contact partner",
  );
  if (!o) fail(404, "Order unavailable.");
  const partner = o.partner
    ? await User.findById(o.partner).select("+businessPhone")
    : null;
  await Audit.create({
    actor: res.locals.user._id,
    action: "Order contact viewed: " + reason,
    target: String(o._id),
  });
  res.set("Cache-Control", "no-store").json({
    data: {
      email: o.contact?.email,
      phone: o.contact?.phone,
      businessPhone: partner?.businessPhone,
    },
  });
});
administration.get("/notifications", async (req, res) => {
  const n = page.parse(req.query.page),
    user = res.locals.user._id;
  const [r, unread] = await Promise.all([
    paginate(
      Notice,
      [{ $match: { user } }, { $sort: { createdAt: -1, _id: 1 } }],
      n,
    ),
    Notice.countDocuments({ user, read: { $ne: true } }),
  ]);
  res.json({ data: { ...r, unread } });
});
administration.patch("/notifications/:id", async (req, res) => {
  const read = z.boolean().parse(req.body.read);
  const r = await Notice.updateOne(
    { _id: id.parse(req.params.id), user: res.locals.user._id },
    { read },
  );
  if (!r.matchedCount) fail(404, "Notification unavailable.");
  res.sendStatus(204);
});
administration.post("/orders/:id/reconcile", async (req, res) => {
  const o = await Order.findOne({
    _id: id.parse(req.params.id),
    method: "RAZORPAY",
  });
  if (!o?.gatewayId) fail(409, "No provider order to reconcile.");
  checkGatewayMode(o);
  const payments = await gateway(
    "orders/" + encodeURIComponent(o.gatewayId) + "/payments",
  );
  const payment = payments.items?.find(
    (p: any) =>
      p.order_id === o.gatewayId &&
      p.status === "captured" &&
      p.amount === o.total &&
      p.currency === (o.currency || "INR"),
  );
  if (!payment) fail(409, "The provider has no matching captured payment.");
  await captured(payment, "capture-" + payment.id);
  await Audit.create({
    actor: res.locals.user._id,
    action: "Reconciled provider payment",
    target: String(o._id),
  });
  res.sendStatus(204);
});
administration.post("/orders/:id/refund", async (req, res) => {
  const reason = z.string().trim().min(4).max(1000).parse(req.body.reason);
  await mongoose.connection.transaction(async (session) => {
    const o = await Order.findOne({
      _id: id.parse(req.params.id),
      paid: true,
      status: { $in: ["DELIVERED", "REFUND_PENDING"] },
    }).session(session);
    if (!o) fail(409, "Order is ineligible.");
    if(o.status==="REFUND_PENDING"){
      // Older paid cancellations could be left without an actionable refund.
      await Refund.findOneAndUpdate({order:o._id,status:"REJECTED"},
        {$set:{user:o.user,reason,status:"REQUESTED",mandatory:true}},
        {upsert:true,session});
    }else{
      await Refund.create([{order:o._id,user:o.user,reason,status:"REQUESTED"}],{session});
    }
    await Audit.create(
      [
        {
          actor: res.locals.user._id,
          action: "Requested refund",
          target: String(o._id),
        },
      ],
      { session },
    );
  });
  res.sendStatus(201);
});
administration.get("/categories", async (_req, res) =>
  res.json({
    data: await Product.aggregate([
      { $group: { _id: "$category", products: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
  }),
);
administration.patch("/categories", async (req, res) => {
  const v = z
    .object({
      from: z.string().min(1).max(50),
      to: z.string().trim().min(1).max(50),
    })
    .parse(req.body);
  await mongoose.connection.transaction(async (session) => {
    const r = await Product.updateMany(
      { category: v.from },
      { category: v.to },
      { session },
    );
    if (!r.matchedCount) fail(404, "Category unavailable.");
    await Audit.create(
      [
        {
          actor: res.locals.user._id,
          action: "Rename category",
          target: v.from + " → " + v.to,
        },
      ],
      { session },
    );
  });
  res.sendStatus(204);
});
administration.get("/inventory", async (req, res) => {
  const n = page.parse(req.query.page);
  const rows = await paginate(
    Batch,
    [
      { $sort: { expires: 1, _id: 1 } },
      {
        $lookup: {
          from: Product.collection.name,
          localField: "product",
          foreignField: "_id",
          pipeline: [{ $project: { name: 1 } }],
          as: "p",
        },
      },
      {
        $project: {
          name: { $first: "$p.name" },
          qty: 1,
          code: 1,
          store: 1,
          expires: 1,
        },
      },
    ],
    n,
  );
  const movements = await Audit.find({ action: /^Inventory adjustment/ })
    .sort("-createdAt")
    .limit(25)
    .lean();
  res.json({ data: { ...rows, movements } });
});
administration.get("/conversations", async (_req, res) => {
  const u = res.locals.user._id;
  const [orders, tickets] = await Promise.all([
    Order.find({ dispatcher: u, status: { $in: active } })
      .select("status packer")
      .limit(100),
    Ticket.find({ agent: u, status: "OPEN" }).select("subject").limit(100),
  ]);
  const rooms = [
    ...orders.flatMap((o) =>
      [
        ["dispatch", "Courier"],
        ["service", "Customer"],
        ...(o.packer && String(o.packer) !== String(u)
          ? [["packing", "Warehouse"]]
          : []),
      ].map(([kind, label]) => ({
        room: kind + ":" + o._id,
        name: label + " #" + String(o._id).slice(-6),
      })),
    ),
    ...tickets.map((t) => ({ room: "ticket:" + t._id, name: t.subject })),
  ];
  const unread = await Message.aggregate([
    {
      $match: {
        room: { $in: rooms.map((r) => r.room) },
        sender: { $ne: u },
        readBy: { $ne: String(u) },
      },
    },
    { $group: { _id: "$room", count: { $sum: 1 } } },
  ]);
  res.json({
    data: rooms.map((r) => ({
      ...r,
      unread: unread.find((x) => x._id === r.room)?.count || 0,
    })),
  });
});
