import mongoose from "mongoose";
import { Coupon, Product, Store } from "./models.js";

const cities = [
  { code: "30608", legacy: "44600", wards: 32 },
  { code: "30802", legacy: "44700", wards: 29 },
  { code: "30702", legacy: "44800", wards: 10 },
];
export const market = {
  name: "Kathmandu Valley Market",
  postcodes: cities.flatMap(({ code, legacy, wards }) => [
    code,
    legacy,
    ...Array.from(
      { length: wards },
      (_, i) => code + String(i + 1).padStart(2, "0"),
    ),
  ]),
  point: { type: "Point", coordinates: [85.324, 27.7172] },
};
export const postcodePattern = /^\d{5}(?:\d{2})?$/;
export function reportingNpr(field: string) {
  return {
    $cond: [
      { $eq: ["$currency", "NPR"] },
      field,
      { $round: [{ $multiply: [field, 1.6] }, 0] },
    ],
  };
}

export async function migrateMarket() {
  const migrations = mongoose.connection.collection("market_migrations");
  const version = "kathmandu-npr-v1";
  await migrations.createIndex({ version: 1 }, { unique: true });
  await mongoose.connection.transaction(async (session) => {
    if (await migrations.findOne({ version }, { session })) return;
    await migrations.insertOne({ version }, { session });
    const convert = (field: string) => ({
      $round: [{ $multiply: ["$" + field, 1.6] }, 0],
    });
    await Product.collection.updateMany(
      {},
      [{ $set: { price: convert("price"), original: convert("original") } }],
      { session },
    );
    await Coupon.collection.updateMany(
      {},
      [{ $set: { minimum: convert("minimum") } }],
      { session },
    );
    await Store.updateOne(
      { code: "market" },
      { $set: market },
      { session, upsert: true },
    );
  });
}
