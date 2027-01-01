import "dotenv/config";
import { z } from "zod";
export const cfg = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    MONGODB_URI: z
      .string()
      .default("mongodb://127.0.0.1:27018/fresh_shope?replicaSet=rs0"),
    JWT_ACCESS_SECRET: z.string().min(32),
    CLIENT_URL: z.string().url().default("http://localhost:5173"),
    SINGLE_ORIGIN: z.enum(["true", "false"]).default("false"),
    CORS_ALLOWED_ORIGINS: z.string().optional(),
    TAX_BPS: z.coerce.number().int().min(0).max(10000).default(0),
  })
  .parse(process.env);
export const origins = (cfg.CORS_ALLOWED_ORIGINS || cfg.CLIENT_URL)
  .split(",")
  .map((x) => x.trim())
  .filter(Boolean);
export const prod = cfg.NODE_ENV === "production";
export const singleOrigin = cfg.SINGLE_ORIGIN === "true";

export const staffOrigins = (
  process.env.STAFF_CLIENT_ORIGINS ||
  (cfg.NODE_ENV === "development"
    ? "http://localhost:5174,http://127.0.0.1:5174"
    : "")
)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
if (prod) {
  for (const key of ["ROUTING_API_URL", "GEOCODING_API_URL"]) {
    const value = process.env[key];
    if (!value) continue;
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw Error(
        key +
          " must be an HTTPS base URL without credentials, query or fragment.",
      );
  }
  if (!process.env.MONGODB_URI) throw Error("Production requires MONGODB_URI.");
  if (!singleOrigin && !staffOrigins.length)
    throw Error("Set STAFF_CLIENT_ORIGINS or enable SINGLE_ORIGIN.");
  if (
    singleOrigin &&
    (staffOrigins.length || origins.some((o) => o !== cfg.CLIENT_URL))
  )
    throw Error("Single-origin hosting requires only the storefront URL.");
  if (!/^mongodb(?:\+srv)?:\/\/[^/?#]+\/[^/?#\s]+(?:\?[^#]*)?$/.test(cfg.MONGODB_URI))
    throw Error("MONGODB_URI must include an explicit database name.");
  if (staffOrigins.includes(cfg.CLIENT_URL))
    throw Error("The staff portal and storefront need separate origins.");
  for (const origin of [cfg.CLIENT_URL, ...origins, ...staffOrigins]) {
    if (
      !URL.canParse(origin) ||
      new URL(origin).protocol !== "https:" ||
      new URL(origin).origin !== origin
    )
      throw Error(
        "Production requires exact HTTPS origins without paths or trailing slashes.",
      );
  }
}
if (!origins.includes(cfg.CLIENT_URL)) origins.push(cfg.CLIENT_URL);
origins.push(...staffOrigins);
