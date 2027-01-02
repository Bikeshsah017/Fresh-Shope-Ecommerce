import mongoose from "mongoose";
import { Banner, Batch, Order, Product } from "./models.js";

export const banners = [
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
export const packCategories = [
  "Fresh Fruits",
  "Vegetables",
  "Dry Fruits",
  "Organic",
];

export function* openingProducts() {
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
      yield {
        slug,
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
      };
    }
}

export function alternatePack(p: InstanceType<typeof Product>) {
  const unit = p.unit === "250 g" ? "500 g" : "250 g";
  const factor = p.unit === "250 g" ? 2 : p.unit === "1 kg" ? 0.25 : 0.5;
  const slug = p.slug + "-" + unit.replace(" ", "");

  return {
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
  };
}

// Explicitly enabled for a named practice database. Keep all inserts atomic.
// Never create login credentials, change an existing catalog or replenish stock.
export async function initializePracticeCatalog(database: string) {
  if (!database || mongoose.connection.name !== database)
    throw Error("Practice catalog database confirmation mismatch.");
  const markers = mongoose.connection.collection("market_migrations");
  const version = "practice-catalog-v1";
  const result = await mongoose.connection.transaction(async (session) => {
    if (await markers.findOne({ version }, { session }))
      return "already initialized";
    await markers.insertOne({ version }, { session });
    if (!(await Banner.exists({}).session(session))) {
      await Banner.insertMany(
        banners.map((copy, position) => ({ copy, position })),
        { session },
      );
    }
    if (
      (await Product.exists({}).session(session)) ||
      (await Batch.exists({}).session(session)) ||
      (await Order.exists({}).session(session))
    )
      return "existing inventory or orders preserved";
    const items = [...openingProducts()].map((row) => new Product(row));
    const packs = items
      .filter((p) => packCategories.includes(p.category))
      .map((p) => new Product(alternatePack(p)));
    const products = [...items, ...packs];
    await Product.insertMany(products, { session });
    const expires = new Date(Date.now() + 90 * 86400000);
    await Batch.insertMany(
      products.map((p) => ({
        product: p._id,
        store: "market",
        code: "opening",
        qty: p.parent ? 40 : 80,
        expires,
      })),
      { session },
    );
    return (
      items.length +
      " products and " +
      packs.length +
      " additional packs imported"
    );
  });
  console.log("Practice catalog:", result);
}
