import { administration } from "./admin.js";
import { geography } from "./geo.js";
import { attachments } from "./attachments.js";
import { fulfillment } from "./fulfillment.js";
import { manage } from "./management.js";
import type { Router } from "express";
import { accounts } from "./auth.js";
import { catalog } from "./catalog.js";
import { sales } from "./orders.js";
import { ops } from "./operations.js";
import { services } from "./services.js";
export function specification() {
  const paths: Record<string, any> = {};
  for (const [prefix, router] of [
    ["/auth", accounts],
    ["/admin", administration],
    ["", geography],
    ["", catalog],
    ["", sales],
    ["", ops],
    ["", services],
    ["", manage],
    ["", fulfillment],
    ["", attachments],
  ] as [string, Router][]) {
    for (const layer of router.stack) {
      const route = layer.route;
      if (!route) continue;
      const routePaths = Array.isArray(route.path) ? route.path : [route.path];
      for (const routePath of routePaths) {
        if (typeof routePath !== "string") continue;
        const path = (prefix + routePath).replace(/:(\w+)/g, "{$1}");
        paths[path] ??= {};
        for (const method of Object.keys((route as any).methods)) {
          const parameters = Array.from(path.matchAll(/\{(\w+)\}/g), (m) => ({
            name: m[1],
            in: "path",
            required: true,
            schema: { type: "string" },
          }));
          if (!["get", "head"].includes(method))
            parameters.push({
              name: "X-Fresh-Request",
              in: "header",
              required: true,
              schema: { type: "string" },
            });
          paths[path][method] = {
            tags: [path.split("/")[1]],
            parameters,
            responses: {
              "200": { description: "Successful response" },
              "401": { description: "Authentication required" },
              "403": { description: "Permission denied" },
              "422": { description: "Invalid input" },
            },
          };
        }
      }
    }
  }
  return {
    openapi: "3.0.3",
    info: { title: "Fresh Shope market API", version: "1.0.0" },
    servers: [{ url: "/api/v1" }],
    components: {
      securitySchemes: {
        bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
    },
    security: [{ bearer: [] }],
    paths,
  };
}
