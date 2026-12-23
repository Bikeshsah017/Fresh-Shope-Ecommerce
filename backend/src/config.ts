import "dotenv/config";
import { z } from "zod";
export const cfg = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    PORT: z.coerce.number().default(4000),
    MONGODB_URI: z
      .string()
      .default("mongodb://127.0.0.1:27018/fresh_shope?replicaSet=rs0"),
    JWT_ACCESS_SECRET: z.string().min(32),
    CLIENT_URL: z.string().url().default("http://localhost:5173"),
    CORS_ALLOWED_ORIGINS: z.string().optional(),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
    TAX_BPS: z.coerce.number().int().min(0).max(10000).default(0),
  })
  .parse(process.env);
export const origins = (cfg.CORS_ALLOWED_ORIGINS || cfg.CLIENT_URL)
  .split(",")
  .map((x) => x.trim());
export const prod = cfg.NODE_ENV === "production";
