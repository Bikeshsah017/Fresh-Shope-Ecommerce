// Run once from a trusted backend environment; never seed demo users in production.
import mongoose from "mongoose";
import argon2 from "argon2";
import { z } from "zod";
import { cfg } from "./config.js";
import { User } from "./models.js";
const email = z.string().trim().toLowerCase().email().parse(process.env.ADMIN_EMAIL);
const password = z.string().min(12).max(128).parse(process.env.ADMIN_PASSWORD);
const name = z.string().trim().min(2).max(80).parse(process.env.ADMIN_NAME || "Store owner");
await mongoose.connect(cfg.MONGODB_URI);
try {
  await User.init();
  if (await User.exists({ email })) throw Error("Account already exists; no changes made.");
  await User.create({ email, name, hash: await argon2.hash(password, { type: argon2.argon2id }), role: "admin", verified: true });
  console.log("Administrator created. Remove ADMIN_PASSWORD from the environment.");
} finally {
  await mongoose.disconnect();
}
