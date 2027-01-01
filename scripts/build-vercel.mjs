import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Vercel needs a literal destination at import time, before the build runs.
const config = JSON.parse(
  readFileSync(new URL("../vercel.json", import.meta.url)),
);
const [api, staff, shop] = config.rewrites;
if (
  api?.source !== "/api/:path*" ||
  !/^https:\/\/[a-z0-9-]+\.onrender\.com\/api\/:path\*$/.test(
    api.destination,
  ) ||
  staff?.source !== "/staff/:path*" ||
  staff.destination !== "/staff/index.html" ||
  shop?.source !== "/(.*)" ||
  shop.destination !== "/index.html"
) {
  throw Error("Check the API, staff and storefront rewrites in vercel.json.");
}

const backend = new URL(api.destination).origin;
if (process.env.VITE_SOCKET_URL && process.env.VITE_SOCKET_URL !== backend) {
  throw Error("Remove VITE_SOCKET_URL or set it to " + backend);
}
if (
  process.env.VITE_API_URL ||
  process.env.VITE_STOREFRONT_URL ||
  process.env.VITE_ADMIN_URL
) {
  throw Error(
    "Remove VITE_API_URL, VITE_STOREFRONT_URL and VITE_ADMIN_URL to use the same-origin proxy.",
  );
}
if (!process.argv.includes("--check")) {
  execSync("npm run build:sites", {
    stdio: "inherit",
    env: { ...process.env, VITE_SOCKET_URL: backend },
  });
}
