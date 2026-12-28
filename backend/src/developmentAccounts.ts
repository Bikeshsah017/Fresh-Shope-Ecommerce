import argon2 from "argon2";
import { randomBytes } from "node:crypto";
import { mkdir, open } from "node:fs/promises";
import { prod } from "./config.js";
import { User } from "./models.js";

const roles = [
  "admin",
  "warehouse",
  "dispatch",
  "support",
  "delivery",
  "customer",
];

export async function seedDevelopmentAccounts() {
  if (prod) throw Error("Development accounts are disabled in production.");
  await mkdir(".local", { recursive: true });
  const file = await open(".local/accounts.txt", "a+", 0o600);
  try {
    const size = (await file.stat()).size;
    const last = Buffer.alloc(1);
    if (size) await file.read(last, 0, 1, size - 1);
    let separator = size && last[0] !== 10 ? "\n" : "";
    for (const role of roles) {
      const email = role + "@fresh.example";
      if (await User.exists({ email })) continue;
      const password = randomBytes(18).toString("base64url");
      await User.create({
        name: "Market " + role,
        email,
        role,
        hash: await argon2.hash(password),
        verified: true,
        online: true,
      });
      await file.appendFile(separator + email + " " + password + "\n");
      separator = "";
    }
  } finally {
    await file.close();
  }
}
