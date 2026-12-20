import fs from "node:fs/promises";
import path from "node:path";
import mongoose from "mongoose";
import dotenv from "dotenv";
export default async function teardown() {
  dotenv.config({ path: "backend/.env" });
  const f = ".local/browser-fixture.json";
  const { name, dir } = JSON.parse(await fs.readFile(f, "utf8"));
  if (
    !/^fresh_browser_[0-9a-f]{12}$/.test(name) ||
    path.dirname(dir) !== path.resolve(".local") ||
    !/^browser-[0-9a-f]{12}$/.test(path.basename(dir))
  )
    throw Error("Unknown fixture");
  const uri = new URL(
    process.env.MONGODB_URI || "mongodb://127.0.0.1:27018/?replicaSet=rs0",
  );
  uri.pathname = "/" + name;
  const db = await mongoose.createConnection(uri.href).asPromise();
  await db.dropDatabase();
  await db.close();
  await fs.rm(dir, { recursive: true });
  await fs.unlink(f);
}
