import { ensureMarketSlots } from "./deliverySlots.js";
import {
  banners,
  openingProducts,
  alternatePack,
  packCategories,
} from "./practiceCatalog.js";
import mongoose from "mongoose";
import { seedDevelopmentAccounts } from "./developmentAccounts.js";
import { cfg, prod } from "./config.js";
import {
  User,
  Slot,
  Batch,
  Product,
  Coupon,
  Banner,
  Order,
  Review,
} from "./models.js";
if (prod) throw Error("Development seed requires a development database.");
import { migrateMarket } from "./nepal.js";
await mongoose.connect(cfg.MONGODB_URI);
await migrateMarket();
for (const [position, copy] of banners.entries())
  await Banner.updateOne(
    { position },
    { $setOnInsert: { copy } },
    { upsert: true },
  );
for (const row of openingProducts()) {
  const { slug, image } = row;
  const item = await Product.findOneAndUpdate(
    { slug },
    { $setOnInsert: row },
    { upsert: true, returnDocument: "after" },
  );
  // Existing installations may have missing images on both the base SKU and its packs.
  await Product.updateMany(
    {
      $or: [{ _id: item._id }, { parent: item._id }],
      image: { $in: [null, ""] },
    },
    { $set: { image: item.image || image } },
  );
  await Batch.updateOne(
    { product: item._id, store: "market", code: "opening" },
    {
      $setOnInsert: {
        qty: 80,
        expires: new Date(Date.now() + 90 * 86400000),
      },
    },
    { upsert: true },
  );
}
for (const p of await Product.find({
  parent: null,
  category: { $in: packCategories },
})) {
  const pack = alternatePack(p);
  const v = await Product.findOneAndUpdate(
    { slug: pack.slug },
    { $setOnInsert: pack },
    { upsert: true, returnDocument: "after" },
  );
  await Batch.updateOne(
    { product: v._id, store: "market", code: "opening" },
    {
      $setOnInsert: { qty: 40, expires: new Date(Date.now() + 90 * 86400000) },
    },
    { upsert: true },
  );
}
await ensureMarketSlots();
await Coupon.updateOne(
  { code: "FRESH10" },
  { $setOnInsert: { percent: 10, minimum: 48000 } },
  { upsert: true },
);
await seedDevelopmentAccounts();
if (cfg.NODE_ENV === "development") {
  const u = await User.findOne({ email: "customer@fresh.example" }),
    slot = await Slot.findOne().sort("start"),
    p = await Product.findOne({ slug: "gala-apples" });
  await mongoose.connection.transaction(async (session) => {
    if (
      await Order.exists({ user: u._id, key: "seed-delivered" }).session(
        session,
      )
    )
      return;
    const batch = await Batch.findOneAndUpdate(
      { product: p._id, qty: { $gt: 0 } },
      { $inc: { qty: -1 } },
      { session },
    );
    if (!batch) return;
    const at = new Date(Date.now() - 86400000);
    await Order.create(
      [
        {
          user: u._id,
          key: "seed-delivered",
          currency: "NPR",
          items: [
            {
              product: p._id,
              name: p.name,
              unit: p.unit,
              price: p.price,
              qty: 1,
              allocations: [{ batch: batch._id, qty: 1 }],
            },
          ],
          address: {
            label: "Sample home",
            line: "Example Market Road",
            postcode: "3060801",
          },
          slot: slot._id,
          slotLabel: "Development sample delivery",
          subtotal: p.price,
          discount: 0,
          tax: 0,
          fee: 4640,
          total: p.price + 4640,
          method: "SIMULATED",
          paid: true,
          status: "DELIVERED",
          timeline: [
            { status: "CONFIRMED", at, actor: u._id },
            {
              status: "DELIVERED",
              at: new Date(at.getTime() + 3600000),
              actor: u._id,
            },
          ],
        },
      ],
      { session },
    );
    await Review.create(
      [
        {
          product: p._id,
          user: u._id,
          rating: 5,
          body: "Development sample review: crisp apples in the one-kilo pack.",
        },
      ],
      { session },
    );
  });
}
console.log(
  "Seed ready. Generated account credentials are in backend/.local/accounts.txt",
);
await mongoose.disconnect();
