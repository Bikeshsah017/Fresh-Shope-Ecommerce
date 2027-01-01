import {
  productUpload,
  productFields,
  preparePhoto,
  storePhoto,
} from "./productPhotos.js";
import { ensureMarketSlots } from "./deliverySlots.js";
import { postcodePattern } from "./nepal.js";
import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { auth, allow, fail } from "./auth.js";
import {
  ProductPhoto,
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
  description: z.string().trim().min(1).max(2000),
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
export async function stockRows(rows: any[], store = "market") {
  const counts = await Batch.aggregate([
    {
      $match: {
        product: { $in: rows.map((r) => r._id) },
        store,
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
catalog.get("/product-photos/:id", async (req, res) => {
  const photo = await ProductPhoto.findById(id.parse(req.params.id)).select(
    "bytes",
  );
  if (!photo) fail(404, "Product photo unavailable.");
  res
    .set({
      "Cache-Control": "public, max-age=31536000, immutable",
      "Cross-Origin-Resource-Policy": "cross-origin",
    })
    .type("image/webp")
    .send(photo.bytes);
});
const storeCode = z.string().trim().min(1).max(80).default("market");
async function listProducts(
  req: import("express").Request,
  res: import("express").Response,
  archived = false,
  savedIds?: string[],
) {
  const q = z
    .object({
      store: storeCode,
      variants: z.enum(["true"]).optional(),
      offers: z.enum(["true"]).optional(),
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
  const filter: any = { active: !archived };
  if (!q.variants && !savedIds) filter.parent = null;
  if (savedIds) filter._id = { $in: savedIds };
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
    filter.$and = [{ _id: { $in: matches.map((x) => x._id) } }];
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
    .sort(q.sort === "featured" ? "-featured sku" : q.sort + " sku")
    .skip((q.page - 1) * q.limit)
    .limit(q.limit);
  res.json({
    data: await stockRows(rows, q.store),
    meta: { page: q.page, total: await Product.countDocuments(filter) },
  });
}
catalog.get("/products", (req, res) => listProducts(req, res));
// Guests also have wishlists. Look up only public, active product IDs, including exact packs.
catalog.post("/products/saved", async (req, res) => {
  const { ids } = z.object({ids: z.array(id).max(500)}).parse(req.body);
  await listProducts(req, res, false, ids);
});
catalog.get("/products/:slug", async (req, res) => {
  const p = await Product.findOne({ slug: req.params.slug, active: true });
  if (!p) fail(404, "Product unavailable.");
  res.json({
    data: (await stockRows([p], storeCode.parse(req.query.store)))[0],
  });
});
catalog.get("/categories", async (_req, res) =>
  res.json({ data: await Product.distinct("category", { active: true }) }),
);
catalog.get("/stores", async (_req, res) =>
  res.json({ data: await Store.find() }),
);
catalog.get("/slots", async (_req, res) => {
  await ensureMarketSlots();
  const slots = await Slot.find({
    start: { $gt: new Date() },
    capacity: { $gt: 0 },
  }).sort("start");
  res.json({ data: slots });
});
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
      storeCode.parse(req.query.store),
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
catalog.get("/archived-products", allow("admin"), (req, res) =>
  listProducts(req, res, true),
);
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
      { returnDocument: "after" },
    ),
  });
});
export const openingBatch = z.object({
  store: storeCode,
  code: z.string().trim().min(1).max(60),
  qty: z.number().int().min(1).max(10000),
  expires: z.coerce
    .date()
    .refine(
      (date) => date.getTime() > Date.now(),
      "Enter a future expiry date.",
    ),
});

// Touch the parent in the transaction so a concurrent archive or reparent cannot orphan a pack.
async function validateParent(parent: string, session: mongoose.ClientSession) {
  const result = await Product.updateOne(
    { _id: parent, parent: null, active: true },
    { $inc: { packRevision: 1 } },
    { session },
  );
  if (!result.matchedCount) fail(422, "Choose an active standalone product.");
}
async function ensureNoPacks(key: string, session: mongoose.ClientSession) {
  if (await Product.exists({ parent: key, active: true }).session(session))
    fail(409, "Move or archive the active pack sizes for this product first.");
}
catalog.post("/products", allow("admin"), productUpload, async (req, res) => {
  const multipart = !!req.is("multipart/form-data");
  const { openingStock, ...v } = productSchema
    .extend({ parent: id.optional(), openingStock: openingBatch.optional() })
    .parse(productFields(req.body, multipart));
  const bytes = multipart ? await preparePhoto(req.file) : undefined;
  const product = await mongoose.connection.transaction(async (session) => {
    if (v.parent) await validateParent(v.parent, session);
    if (
      openingStock &&
      !(await Store.exists({ code: openingStock.store }).session(session))
    )
      fail(422, "Choose an available stock location.");
    const image = bytes ? await storePhoto(bytes, session) : v.image;
    const [created] = await Product.create([{ ...v, image }], { session });
    if (openingStock) {
      await Batch.create([{ ...openingStock, product: created._id }], {
        session,
      });
      await Audit.create(
        [
          {
            actor: res.locals.user._id,
            action:
              "Opening stock " + openingStock.qty + " at " + openingStock.store,
            target: String(created._id),
          },
        ],
        { session },
      );
    }
    return created;
  });
  res.status(201).json({ data: product });
});
catalog.patch(
  "/products/:id",
  allow("admin"),
  productUpload,
  async (req, res) => {
    const key = id.parse(req.params.id);
    const fields = productSchema
      .partial()
      .extend({ parent: id.nullable().optional() })
      .parse(productFields(req.body, !!req.is("multipart/form-data")));
    const bytes = req.file ? await preparePhoto(req.file) : undefined;
    const product = await mongoose.connection.transaction(async (session) => {
      const previous = await Product.findById(key).session(session);
      if (!previous) fail(404, "Product missing.");
      const parent =
        fields.parent === undefined ? previous.parent : fields.parent;
      if (parent && (fields.active ?? previous.active)) {
        if (String(parent) === String(previous._id))
          fail(422, "A product cannot be its own parent.");
        await validateParent(String(parent), session);
      }
      if (parent || fields.active === false) await ensureNoPacks(key, session);
      const update = bytes
        ? { ...fields, image: await storePhoto(bytes, session) }
        : fields;
      const p = await Product.findByIdAndUpdate(key, update, {
        session,
        returnDocument: "after",
        runValidators: true,
      });
      if (!p) fail(404, "Product missing.");
      return p;
    });
    res.json({ data: product });
  },
);
catalog.delete("/products/:id", allow("admin"), async (req, res) => {
  const key = id.parse(req.params.id);
  await mongoose.connection.transaction(async (session) => {
    await ensureNoPacks(key, session);
    await Product.updateOne({ _id: key }, { active: false }, { session });
  });
  res.sendStatus(204);
});
catalog.post("/inventory", allow("warehouse", "admin"), async (req, res) => {
  const v = z
    .object({
      product: id,
      code: z.string().min(1).max(60),
      store: z.string().min(1).max(80).default("market"),
      delta: z.number().int().min(-10000).max(10000),
      expires: z.coerce.date(),
    })
    .parse(req.body);
  if (!(await Product.exists({ _id: v.product })))
    fail(404, "Product missing.");
  await mongoose.connection.transaction(async (session) => {
    if (!(await Store.exists({ code: v.store }).session(session)))
      fail(404, "Store unavailable.");
    const filter: any = { product: v.product, code: v.code, store: v.store };
    if (v.delta < 0) filter.qty = { $gte: -v.delta };
    const batch = await Batch.findOneAndUpdate(
      filter,
      { $inc: { qty: v.delta }, $setOnInsert: { expires: v.expires } },
      { returnDocument: "after", upsert: v.delta >= 0, session },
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
      { upsert: true, returnDocument: "after" },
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
      { upsert: true, returnDocument: "after", session },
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
