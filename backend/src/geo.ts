import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { auth, fail } from "./auth.js";
import { Store } from "./models.js";
import { postcodePattern } from "./nepal.js";
export const geography = Router();
geography.use("/geo", auth, rateLimit({ windowMs: 60000, limit: 75 }));
const coordinates = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
geography.post("/geo/service", async (req, res) => {
  const v = z
    .object({
      postcode: z.string().regex(postcodePattern),
      point: coordinates.optional(),
    })
    .parse(req.body);
  const filter: any = { postcodes: v.postcode };
  if (v.point)
    filter.point = {
      $near: {
        $geometry: { type: "Point", coordinates: [v.point.lng, v.point.lat] },
      },
    };
  res.json({
    data: await Store.findOne(filter)
      .sort(v.point ? {} : { code: 1 })
      .select("code name point"),
  });
});
geography.post("/geo/:operation", async (req, res) => {
  const op = z.enum(["search", "reverse"]).parse(req.params.operation);
  if (!process.env.GEOCODING_API_URL)
    fail(503, "Address lookup is unavailable. Enter the address manually.");
  const url = new URL(
    op === "search" ? "api/" : "reverse/",
    process.env.GEOCODING_API_URL.replace(/\/?$/, "/"),
  );
  if (op === "search") {
    url.searchParams.set(
      "q",
      z.string().trim().min(3).max(180).parse(req.body.q),
    );
    url.searchParams.set("lat", "27.7172");
    url.searchParams.set("lon", "85.324");
    url.searchParams.set("countrycode", "np");
  } else {
    const { lat, lng } = coordinates.parse(req.body);
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lng));
  }
  url.searchParams.set("limit", op === "search" ? "5" : "1");
  const response = await fetch(url, {
    signal: AbortSignal.timeout(5000),
    headers: process.env.GEOCODING_TOKEN
      ? { Authorization: "Bearer " + process.env.GEOCODING_TOKEN }
      : {},
  });
  if (!response.ok) fail(503, "Address lookup unavailable.");
  const body = (await response.json()) as any;
  const results = (body.features || [])
    .filter((f: any) => f.geometry?.type === "Point")
    .map((f: any) => {
      const p = f.properties || {};
      return {
        line: [
          ...new Set(
            [p.name, p.housenumber, p.street, p.district, p.city].filter(
              Boolean,
            ),
          ),
        ].join(", "),
        city: p.city || "",
        postcode: p.postcode || "",
        lng: f.geometry.coordinates[0],
        lat: f.geometry.coordinates[1],
      };
    });
  res.json({ data: results });
});
