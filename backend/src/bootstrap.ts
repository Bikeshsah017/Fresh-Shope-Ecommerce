import { readFile } from "node:fs/promises";
import argon2 from "argon2";
import mongoose from "mongoose";
import { z } from "zod";
import { productSchema, openingBatch } from "./catalog.js";
import { cfg, prod } from "./config.js";
import { ensureMarketSlots } from "./deliverySlots.js";
import { Batch, Product, User } from "./models.js";
import { migrateMarket } from "./nepal.js";

// Explicit opt-in on Render or by manual invocation. Never promote an existing user.
async function bootstrap() {
  if (!prod) throw Error("Use the development seed outside production.");
  const email = z
    .string()
    .trim()
    .email()
    .toLowerCase()
    .parse(process.env.BOOTSTRAP_ADMIN_EMAIL?.trim() || "admin@fresh.invalid");
  const password = z
    .string()
    .min(16)
    .max(128)
    .parse(process.env.BOOTSTRAP_ADMIN_PASSWORD);
  const file = process.env.BOOTSTRAP_CATALOG;
  const rows = file
    ? z
        .array(
          productSchema
            .extend({
              openingStock: openingBatch
                .extend({ store: z.literal("market") })
                .strict()
                .optional(),
            })
            .strict(),
        )
        .min(1)
        .max(500)
        .parse(JSON.parse(await readFile(file, "utf8")))
    : [];
  const hash = await argon2.hash(password, { type: argon2.argon2id });
  await mongoose.connect(cfg.MONGODB_URI);
  if (mongoose.connection.name !== process.env.BOOTSTRAP_DATABASE)
    throw Error("Database confirmation mismatch.");
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  await migrateMarket();
  const markers = mongoose.connection.collection("market_migrations");
  await mongoose.connection.transaction(async (session) => {
    const version = "initial-admin-v1";
    if (await markers.findOne({ version }, { session })) {
      console.log(
        "Already initialized. Use the staff portal for further changes.",
      );
      return;
    }
    if (
      await User.exists({ $or: [{ role: "admin" }, { email }] }).session(
        session,
      )
    )
      throw Error("Administrator or email already exists.");
    await markers.insertOne({ version }, { session });
    await User.create(
      [{
        name: "Administrator",
        role: "admin",
        email,
        hash,
        verified: !email.endsWith(".invalid"),
      }],
      { session },
    );
    for (const { openingStock, ...fields } of rows) {
      const [product] = await Product.create([fields], { session });
      if (openingStock)
        await Batch.create([{ ...openingStock, product: product._id }], {
          session,
        });
    }
  });
  await ensureMarketSlots();
  console.log("Production setup complete.");
}

try {
  await bootstrap();
} catch (error) {
  console.error(
    "Setup failed. Check database confirmation, admin credentials and unique catalog entries.",
  );
  if (error instanceof z.ZodError)
    console.error(error.issues.map((i) => i.path.join(".")));
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
