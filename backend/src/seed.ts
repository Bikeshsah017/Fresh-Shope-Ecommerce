import mongoose from "mongoose";
import argon2 from "argon2";
import { devAccounts } from "./devAccounts.js";
import fs from "node:fs/promises";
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
const accounts = devAccounts(process.env);
import { migrateMarket } from "./nepal.js";
await mongoose.connect(cfg.MONGODB_URI);
await migrateMarket();
await fs.mkdir(".local", { recursive: true });
const banners = [
  [
    "The harvest edit",
    "Your daily dose",
    "of fresh.",
    "Seasonal fruits, crisp vegetables, and everyday essentials, all in one basket.",
    "Shop the harvest",
    "/shop",
  ],
  [
    "The bakery edit",
    "Fresh from",
    "the oven.",
    "Explore the bakery shelf for sourdough, soft rolls, and everyday loaves.",
    "Shop bakery",
    "/shop?category=Bakery",
  ],
  [
    "The pantry edit",
    "Stock up on",
    "the good stuff.",
    "Find grains, pulses, and kitchen staples for the week ahead.",
    "Shop pantry",
    "/shop?category=Pantry",
  ],
];

for (const [position, copy] of banners.entries())
  await Banner.updateOne(
    { position },
    { $setOnInsert: { copy } },
    { upsert: true },
  );
const groups = [
  [
    "Fresh Fruits",
    "Gala Apples|Cavendish Bananas|Alphonso Mangoes|Pomegranates|Green Grapes|Navel Oranges|Papaya|Watermelon",
  ],
  [
    "Vegetables",
    "Vine Tomatoes|Broccoli|Baby Carrots|Red Onions|Bell Peppers|French Beans|Sweet Potatoes|Garden Peas",
  ],
  [
    "Organic",
    "Organic Spinach|Organic Cucumbers|Organic Beetroot|Organic Kale|Organic Carrots|Organic Brown Rice|Organic Moong Dal|Organic Flaxseed",
  ],
  [
    "Bakery",
    "Sourdough Loaf|Whole Wheat Bread|Dinner Rolls|Multigrain Loaf|Sesame Bagels|Rye Bread|Butter Croissants|Pita Bread",
  ],
  [
    "Healthy Snacks",
    "Oat Cookies|Roasted Chickpeas|Millet Crackers|Rice Cakes|Peanut Chikki|Puffed Millet|Roasted Makhana|Baked Banana Chips",
  ],
  [
    "Dry Fruits",
    "California Almonds|Whole Cashews|Golden Raisins|Medjool Dates|Pistachios|Walnut Halves|Dried Apricots|Dried Figs",
  ],
  [
    "Fresh Juices",
    "Orange Juice|Apple Juice|Watermelon Juice|Pineapple Juice|Guava Juice|Pomegranate Juice|Carrot Juice|Sweet Lime Juice",
  ],
  [
    "Pantry",
    "Basmati Rice|Rolled Oats|Chana Dal|Whole Wheat Flour|Coconut Oil|Cumin Seeds|Turmeric Powder|Jaggery Cubes",
  ],
];
const photos: Record<string, string> = {
  "Gala Apples": "apples",
  "Cavendish Bananas": "bananas",
  "Vine Tomatoes": "tomatoes",
  Broccoli: "broccoli",
  "Sourdough Loaf": "bread",
  "Oat Cookies": "cookies",
  "California Almonds": "almonds",
  "Orange Juice": "juice",
};
let index = 0;
for (const [category, names] of groups)
  for (const [i, name] of names.split("|").entries()) {
    const slug = name.toLowerCase().replaceAll(" ", "-");
    const image = "/images/" + (photos[name] ?? slug) + ".webp";
    const price = [129, 59, 49, 89, 99, 149, 99, 79][index % 8] * 160;
    const unit =
      category === "Fresh Juices"
        ? "500 ml"
        : category === "Bakery"
          ? "1 pack"
          : category === "Fresh Fruits"
            ? "1 kg"
            : category === "Vegetables"
              ? "500 g"
              : "250 g";
    const item = await Product.findOneAndUpdate(
      { slug },
      {
        $setOnInsert: {
          name,
          category,
          sku: "FS-" + String(++index).padStart(4, "0"),
          unit,
          description:
            name +
            " from our " +
            category.toLowerCase() +
            " collection. Packed in " +
            unit +
            " portions.",
          price,
          original: price + 3200,
          organic: category === "Organic",
          featured: !!photos[name],
          seasonal: i < 2,
          active: true,
          image,
          ingredients: [],
          allergens: [],
        },
      },
      { upsert: true, new: true },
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
  category: { $in: ["Fresh Fruits", "Vegetables", "Dry Fruits", "Organic"] },
})) {
  const unit = p.unit === "250 g" ? "500 g" : "250 g";
  const factor = p.unit === "250 g" ? 2 : p.unit === "1 kg" ? 0.25 : 0.5;
  const slug = p.slug + "-" + unit.replace(" ", "");
  const v = await Product.findOneAndUpdate(
    { slug },
    {
      $setOnInsert: {
        parent: p._id,
        slug,
        name: p.name,
        category: p.category,
        description: p.name + " in a " + unit + " pack.",
        sku: p.sku + "-B",
        unit,
        price: Math.round(p.price * factor),
        original: Math.round(p.original * factor),
        organic: p.organic,
        featured: false,
        image: p.image,
        active: true,
      },
    },
    { upsert: true, new: true },
  );
  await Batch.updateOne(
    { product: v._id, store: "market", code: "opening" },
    {
      $setOnInsert: { qty: 40, expires: new Date(Date.now() + 90 * 86400000) },
    },
    { upsert: true },
  );
}
for (let d = 1; d <= 7; d++) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + d);
  date.setUTCHours(3, 15, 0, 0);
  // Keep existing reservations attached to their original slot ID.
  const previousStart = new Date(date.getTime() + 15 * 60000);
  await Slot.updateOne(
    { store: "market", start: { $in: [date, previousStart] }, label: /9 AM/ },
    { $set: { start: date } },
  );
  await Slot.updateOne(
    { store: "market", start: date },
    {
      $setOnInsert: {
        label:
          date.toLocaleDateString("en-NP", {
            day: "numeric",
            month: "short",
            timeZone: "Asia/Kathmandu",
          }) + " · 9 AM – 12 PM",
        capacity: 40,
      },
    },
    { upsert: true },
  );
}
await Coupon.updateOne(
  { code: "FRESH10" },
  { $setOnInsert: { percent: 10, minimum: 48000 } },
  { upsert: true },
);
for (const { role, email, password } of accounts) {
  const existing = await User.findOne({ email }).select("+hash");
  if (existing) {
    if (existing.role !== role) throw Error("Development email belongs to a different role: " + email);
    if (process.env["DEV_" + role.toUpperCase() + "_PASSWORD"] && !(await argon2.verify(existing.hash, password)))
      console.warn("Existing password preserved for " + email + "; environment credentials only apply on first seed.");
    continue;
  }
  await User.create({
    name: "Market " + role,
    email,
    role,
    hash: await argon2.hash(password),
    verified: true,
    online: true,
  });
  await fs.appendFile(".local/accounts.txt", email + " " + password + "\n", {
    mode: 0o600,
  });
}
if (cfg.NODE_ENV === "development") {
  const u = await User.findOne({ email: accounts.find(a => a.role === "customer")!.email }),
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
