import { postcodePattern } from "./nepal.js";
import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { auth, allow, fail } from "./auth.js";
import {
  Product,
  Banner,
  Batch,
  Basket,
  Address,
  Slot,
  Store,
  Notice,
  Review,
  Order,
  Audit,
} from "./models.js";
export const id = z.string().regex(/^[0-9a-f]{24}$/i);
export const lines = z
  .array(z.object({ product: id, qty: z.number().int().min(1).max(99) }))
  .max(100)
  .refine(
    (a) => new Set(a.map((x) => x.product)).size === a.length,
    "Duplicate product",
  );
export const addressSchema = z
  .object({
    store: z.string().max(80).optional(),
    city: z.string().trim().max(100).optional(),
    landmark: z.string().trim().max(160).optional(),
    label: z.string().min(1).max(60),
    line: z.string().min(6).max(300),
    postcode: z.string().regex(postcodePattern),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .refine((v) => (v.lat == null) === (v.lng == null), "Enter both coordinates.")
  .transform((v) => ({
    ...v,
    location:
      v.lat == null
        ? undefined
        : { type: "Point", coordinates: [v.lng, v.lat] },
  }));
export const catalog = Router();
export const productSchema = z.object({
  name: z.string().min(2).max(100),
  slug: z.string().regex(/^[a-z0-9-]+$/),
  sku: z.string().min(1).max(30),
  description: z.string().max(2000),
  category: z.string().min(1).max(50),
  unit: z.string().min(1).max(30),
  price: z.number().int().positive(),
  original: z.number().int().positive(),
  image: z.string().regex(/^$|^\/images\/[a-z-]+\.webp$/),
  organic: z.boolean(),
  featured: z.boolean(),
  subcategory: z.string().max(60).optional(),
  origin: z.string().max(150).optional(),
  ingredients: z.array(z.string().max(100)).max(100).optional(),
  allergens: z.array(z.string().max(100)).max(100).optional(),
  nutrition: z.record(z.string(), z.string().max(50)).optional(),
  images: z
    .array(z.string().regex(/^[/]images[/][a-z-]+[.]webp$/))
    .max(8)
    .optional(),
  seasonal: z.boolean().optional(),
  active: z.boolean().optional(),
});
export async function stockRows(rows: any[]) {
  const counts = await Batch.aggregate([
    {
      $match: {
        product: { $in: rows.map((r) => r._id) },
        store: "market",
        expires: { $gt: new Date() },
      },
    },
    { $group: { _id: "$product", stock: { $sum: "$qty" } } },
  ]);
  const ratings = await Review.aggregate([
    { $match: { product: { $in: rows.map((r) => r._id) } } },
    {
      $group: {
        _id: "$product",
        average: { $avg: "$rating" },
        count: { $sum: 1 },
      },
    },
  ]);
  const reviews = new Map(ratings.map((v) => [String(v._id), v]));
  const map = new Map(counts.map((r) => [String(r._id), r.stock]));
  return rows.map((r) => ({
    ...r.toObject(),
    averageRating: reviews.get(String(r._id))?.average ?? null,
    reviewCount: reviews.get(String(r._id))?.count || 0,
    stock: map.get(String(r._id)) || 0,
  }));
}
catalog.get("/products", async (req, res) => {
  const q = z
    .object({
      variants: z.enum(["true"]).optional(),
      offers: z.enum(["true"]).optional(),
      ids: z.string().transform((v) => v.split(",")).pipe(z.array(id).min(1).max(100)).optional(),
      q: z.string().max(80).optional(),
      category: z.string().max(50).optional(),
      sort: z.enum(["name", "price", "-price", "featured"]).default("featured"),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(200).default(24),
      organic: z.enum(["true"]).optional(),
      featured: z.enum(["true"]).optional(),
      seasonal: z.enum(["true"]).optional(),
      rating: z.coerce.number().min(1).max(5).optional(),
      min: z.coerce.number().nonnegative().optional(),
      max: z.coerce.number().nonnegative().optional(),
    })
    .parse(req.query);
  const filter: any = { active: true };
  if (!q.variants) filter.parent = null;
  if (q.ids) filter._id = { $in: q.ids };
  if (q.offers) filter.$expr = { $gt: ["$original", "$price"] };
  if (q.q)
    filter.name = {
      $regex: q.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      $options: "i",
    };
  if (q.seasonal) filter.seasonal = true;
  if (q.rating) {
    const matches = await Review.aggregate([
      { $group: { _id: "$product", avg: { $avg: "$rating" } } },
      { $match: { avg: { $gte: q.rating } } },
    ]);
    const matchingIds = new Set(matches.map((x) => String(x._id)));
    filter._id = { $in: q.ids ? q.ids.filter((item) => matchingIds.has(item)) : matches.map((x) => x._id) };
  }
  if (q.category) filter.category = q.category;
  if (q.organic) filter.organic = true;
  if (q.featured) filter.featured = true;
  if (q.min !== undefined || q.max !== undefined)
    filter.price = {
      ...(q.min !== undefined ? { $gte: q.min } : {}),
      ...(q.max !== undefined ? { $lte: q.max } : {}),
    };
  const rows = await Product.find(filter)
    .sort(q.sort === "featured" ? { featured: -1, sku: 1 } : q.sort)
    .skip((q.page - 1) * q.limit)
    .limit(q.limit);
  res.json({
    data: await stockRows(rows),
    meta: { page: q.page, total: await Product.countDocuments(filter) },
  });
});
catalog.get("/products/:slug", async (req, res) => {
  const p = await Product.findOne({ slug: req.params.slug, active: true });
  if (!p) fail(404, "Product unavailable.");
  res.json({ data: (await stockRows([p]))[0] });
});
catalog.get("/categories", async (_req, res) =>
  res.json({ data: await Product.distinct("category", { active: true }) }),
);
catalog.get("/stores", async (_req, res) =>
  res.json({ data: await Store.find() }),
);
catalog.get("/slots", async (_req, res) =>
  res.json({
    data: await Slot.find({
      start: { $gt: new Date() },
      capacity: { $gt: 0 },
    }).sort("start"),
  }),
);
catalog.get("/variants/:id", async (req, res) => {
  const p = await Product.findById(id.parse(req.params.id));
  if (!p) fail(404, "Product missing.");
  const parent = p.parent || p._id;
  res.json({
    data: await stockRows(
      await Product.find({
        active: true,
        $or: [{ _id: parent }, { parent }],
      }).sort("price"),
    ),
  });
});
catalog.get("/product-reviews/:id", async (req, res) =>
  res.json({
    data: await Review.find({ product: id.parse(req.params.id) })
      .select("rating body createdAt")
      .limit(50),
  }),
);
catalog.get("/banners", async (_req, res) =>
  res.json({ data: await Banner.find().sort("position") }),
);
catalog.use(auth);
catalog.put("/banners/:id", allow("admin"), async (req, res) => {
  const copy = z
    .array(z.string().min(1).max(260))
    .length(6)
    .parse(req.body.copy);
  if (!/^[/]shop([?][a-zA-Z0-9%+&=_-]+)?$/.test(copy[5]))
    fail(422, "Choose a shop destination.");
  res.json({
    data: await Banner.findByIdAndUpdate(
      id.parse(req.params.id),
      { copy },
      { new: true },
    ),
  });
});
catalog.post("/products", allow("admin"), async (req,res)=>{
 const v=productSchema.extend({parent:id.optional()}).parse(req.body);
 if(v.parent && !await Product.exists({_id:v.parent,parent:null,active:true})) fail(422,"Select an active base product.");
 res.status(201).json({data:await Product.create(v)});
});
catalog.patch("/products/:id", allow("admin"), async (req, res) =>
  res.json({
    data:
      (await Product.findByIdAndUpdate(
        id.parse(req.params.id),
        productSchema.partial().parse(req.body),
        { new: true, runValidators: true },
      )) || fail(404, "Product missing."),
  }),
);
catalog.delete("/products/:id", allow("admin"), async (req, res) => {
  await Product.updateOne({ _id: id.parse(req.params.id) }, { active: false });
  res.sendStatus(204);
});
catalog.post("/inventory", allow("warehouse", "admin"), async (req, res) => {
  const v = z
    .object({
      product: id,
      code: z.string().min(1).max(60),
      store:z.string().min(1).max(80).default("market"),
      delta: z.number().int().min(-10000).max(10000),
      expires: z.coerce.date(),
    })
    .parse(req.body);
  if (!(await Product.exists({ _id: v.product })))
    fail(404, "Product missing.");
  await mongoose.connection.transaction(async (session) => {
    if(!(await Store.exists({code:v.store}).session(session))) fail(404,"Store unavailable.");
    const filter: any = { product: v.product, code: v.code, store: v.store };
    if (v.delta < 0) filter.qty = { $gte: -v.delta };
    const batch = await Batch.findOneAndUpdate(
      filter,
      { $inc: { qty: v.delta }, $setOnInsert: { expires: v.expires } },
      { new: true, upsert: v.delta >= 0, session },
    );
    if (!batch) fail(409, "Insufficient stock.");
    await Audit.create(
      [
        {
          actor: res.locals.user._id,
          action: "Inventory adjustment " + v.delta,
          target: String(batch._id),
        },
      ],
      { session },
    );
  });
  res.sendStatus(204);
});
catalog.get("/basket", async (_req, res) =>
  res.json({
    data: (await Basket.findOne({ user: res.locals.user._id })) || {
      lines: [],
      saved: [],
    },
  }),
);
catalog.put("/basket", async (req, res) => {
  const v = z
    .object({ lines: lines.optional(), saved: z.array(id).max(500).optional() })
    .parse(req.body);
  res.json({
    data: await Basket.findOneAndUpdate(
      { user: res.locals.user._id },
      { $set: v },
      { upsert: true, new: true },
    ),
  });
});
catalog.post("/basket/merge", async (req, res) => {
  const v = z
    .object({ lines, saved: z.array(id).max(500), key: z.string().uuid() })
    .parse(req.body);
  const user = res.locals.user._id;
  await mongoose.connection.transaction(async (session) => {
    const b = await Basket.findOneAndUpdate(
      { user },
      { $setOnInsert: { user } },
      { upsert: true, new: true, session },
    );
    if (b.merges.includes(v.key)) return;
    const map = new Map<string, number>(
      b.lines.map((l: any) => [String(l.product), l.qty]),
    );
    for (const l of v.lines)
      map.set(l.product, Math.min(99, (map.get(l.product) || 0) + l.qty));
    b.lines = Array.from(map, ([product, qty]) => ({ product, qty }));
    b.saved = [...new Set([...b.saved, ...v.saved])];
    b.merges.push(v.key);
    await b.save({ session });
  });
  res.json({ data: await Basket.findOne({ user }) });
});
catalog.get("/addresses", async (_req, res) =>
  res.json({ data: await Address.find({ user: res.locals.user._id }) }),
);
catalog.post("/addresses", async (req, res) =>
  res.status(201).json({
    data: await Address.create({
      ...addressSchema.parse(req.body),
      user: res.locals.user._id,
    }),
  }),
);
catalog.delete("/addresses/:id", async (req, res) => {
  await Address.deleteOne({
    _id: id.parse(req.params.id),
    user: res.locals.user._id,
  });
  res.sendStatus(204);
});
catalog.get("/notifications", async (_req, res) =>
  res.json({
    data: await Notice.find({ user: res.locals.user._id })
      .sort("-createdAt")
      .limit(100),
  }),
);
catalog.post("/reviews", async (req, res) => {
  const v = z
    .object({
      product: id,
      rating: z.number().int().min(1).max(5),
      body: z.string().max(1500),
    })
    .parse(req.body);
  if (
    !(await Order.exists({
      user: res.locals.user._id,
      "items.product": v.product,
      status: "DELIVERED",
    }))
  )
    fail(403, "A delivered purchase is required.");
  res
    .status(201)
    .json({ data: await Review.create({ ...v, user: res.locals.user._id }) });
});
