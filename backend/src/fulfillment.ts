import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { auth, allow, fail } from "./auth.js";
import { id } from "./catalog.js";
import { Batch, Product, Slot, Order, Notice, User, Audit } from "./models.js";
import { visible } from "./orders.js";
const { Schema } = mongoose;
export const Replacement = mongoose.model(
  "Substitution",
  new Schema(
    {
      order: { type: Schema.Types.ObjectId, required: true },
      original: { type: Schema.Types.ObjectId, required: true },
      alternative: { type: Schema.Types.ObjectId, required: true },
      name: String,
      qty: Number,
      status: String,
      allocations: [{ batch: Schema.Types.ObjectId, qty: Number }],
    },
    { timestamps: true },
  ).index({ order: 1, original: 1 }, { unique: true }),
);
export const fulfillment = Router();
fulfillment.use(auth);
fulfillment.get("/orders/:id/substitutions", async (req, res) => {
  const o = await Order.findOne({
    _id: id.parse(req.params.id),
    ...visible(res.locals.user),
  });
  if (!o) fail(404, "Order unavailable.");
  res.json({
    data: await Replacement.find({ order: o._id }).select(
      "original alternative name qty status",
    ),
  });
});
fulfillment.post(
  "/orders/:id/substitutions",
  allow("warehouse", "admin"),
  async (req, res) => {
    const v = z.object({ original: id, alternative: id }).parse(req.body);
    if (v.original === v.alternative) fail(422, "Select a different SKU.");
    await mongoose.connection.transaction(async (session) => {
      const o = await Order.findOne({
        _id: id.parse(req.params.id),
        status: "PREPARING",
        substitution: "Contact me",
      }).session(session);
      if (!o) fail(409, "Substitution proposals are unavailable.");
      const l = o.items.find((i: any) => String(i.product) === v.original);
      const p = await Product.findOne({
        _id: v.alternative,
        active: true,
      }).session(session);
      if (!l || !p || p.unit !== l.unit || p.price !== l.price)
        fail(422, "Choose an alternative with the same pack size and price.");
      o.timeline.push({
        status: "SUBSTITUTION_PROPOSED",
        at: new Date(),
        actor: res.locals.user._id,
      });
      await o.save({ session });
      await Replacement.create(
        [{ ...v, order: o._id, name: p.name, qty: l.qty, status: "PROPOSED" }],
        { session },
      );
      await Notice.create(
        [
          {
            user: o.user,
            text: "Review a proposed replacement in your order.",
          },
        ],
        { session },
      );
    });
    res.sendStatus(201);
  },
);
fulfillment.patch("/substitutions/:id", allow("customer"), async (req, res) => {
  const accept = z.boolean().parse(req.body.accept);
  await mongoose.connection.transaction(async (session) => {
    const r = await Replacement.findOne({
      _id: id.parse(req.params.id),
      status: "PROPOSED",
    }).session(session);
    if (!r) fail(409, "Proposal unavailable.");
    const o = await Order.findOne({
      _id: r.order,
      user: res.locals.user._id,
      status: "PREPARING",
    }).session(session);
    if (!o) fail(404, "Order unavailable.");
    if (accept) {
      const line = o.items.find(
        (l: any) => String(l.product) === String(r.original),
      );
      const p = await Product.findOne({
        _id: r.alternative,
        active: true,
      }).session(session);
      if (!p || !line || p.price !== line.price || p.unit !== line.unit)
        fail(409, "Alternative has changed.");
      const slot = await Slot.findById(o.slot).session(session);
      const batches = await Batch.find({
        product: r.alternative,
        store: "market",
        qty: { $gt: 0 },
        expires: { $gt: new Date(Math.max(Date.now(), +slot.start)) },
      })
        .sort("expires")
        .session(session);
      let need = line.qty;
      for (const b of batches) {
        const take = Math.min(need, b.qty);
        b.qty -= take;
        await b.save({ session });
        r.allocations.push({ batch: b._id, qty: take });
        need -= take;
        if (!need) break;
      }
      if (need) fail(409, "Alternative no longer in stock.");
      for (const a of line.allocations)
        await Batch.updateOne(
          { _id: a.batch },
          { $inc: { qty: a.qty } },
          { session },
        );
    }
    r.status = accept ? "ACCEPTED" : "DECLINED";
    await r.save({ session });
    await Order.updateOne(
      { _id: o._id },
      {
        $push: {
          timeline: {
            status: "SUBSTITUTION_" + r.status,
            actor: res.locals.user._id,
            at: new Date(),
          },
        },
      },
      { session },
    );
  });
  res.sendStatus(204);
});
fulfillment.post(
  "/orders/:id/auto-assign",
  allow("admin"),
  async (req, res) => {
    await mongoose.connection.transaction(async (session) => {
      const o = await Order.findOne({
        _id: id.parse(req.params.id),
        status: "PACKED",
      }).session(session);
      if (!o) fail(409, "Order must be packed.");
      const candidates = await User.find({ role: "delivery", online: true })
        .sort("_id")
        .session(session);
      if (!candidates.length) fail(409, "No partners online.");
      const load = await Order.aggregate([
        {
          $match: {
            status: {
              $in: ["PARTNER_ASSIGNED", "PICKED_UP", "OUT_FOR_DELIVERY"],
            },
          },
        },
        { $group: { _id: "$partner", n: { $sum: 1 } } },
      ]).session(session);
      const counts = new Map(load.map((r) => [String(r._id), r.n]));
      candidates.sort(
        (a, b) =>
          (counts.get(String(a._id)) || 0) - (counts.get(String(b._id)) || 0),
      );
      o.partner = candidates[0]._id;
      o.dispatcher = res.locals.user._id;
      o.status = "PARTNER_ASSIGNED";
      o.timeline.push({
        status: o.status,
        at: new Date(),
        actor: o.dispatcher,
      });
      await o.save({ session });
      await Notice.create(
        [
          { user: o.user, text: "Delivery partner assigned." },
          { user: o.partner, text: "A delivery has been assigned to you." },
        ],
        { session, ordered: true },
      );
    });
    res.sendStatus(204);
  },
);
fulfillment.post("/wastage", allow("warehouse", "admin"), async (req, res) => {
  const v = z
    .object({
      product: id,
      code: z.string().min(1).max(60),
      qty: z.number().int().positive(),
      reason: z.enum(["Expired", "Spoilage", "Damaged"]),
    })
    .parse(req.body);
  await mongoose.connection.transaction(async (session) => {
    const b = await Batch.findOneAndUpdate(
      {
        product: v.product,
        code: v.code,
        store: "market",
        qty: { $gte: v.qty },
      },
      { $inc: { qty: -v.qty } },
      { session },
    );
    if (!b) fail(409, "Insufficient batch stock.");
    await Audit.create(
      [
        {
          actor: res.locals.user._id,
          action: "Wastage · " + v.reason + " · " + v.qty + " packs",
          target: String(b._id),
        },
      ],
      { session },
    );
  });
  res.sendStatus(204);
});
fulfillment.get("/wastage", allow("warehouse", "admin"), async (_req, res) =>
  res.json({
    data: await Audit.find({ action: /^Wastage/ })
      .sort("-createdAt")
      .limit(100),
  }),
);
