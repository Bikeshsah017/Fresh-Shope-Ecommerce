import multer from "multer";
import sharp from "sharp";
import type { RequestHandler } from "express";
import type { ClientSession } from "mongoose";
import { fileTypeFromBuffer } from "file-type";
import { z } from "zod";
import { fail } from "./auth.js";
import { ProductPhoto } from "./models.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 1, fieldSize: 16384 },
}).single("image");

export const productUpload: RequestHandler = (req, res, next) =>
  upload(req, res, (error) => {
    if (error instanceof multer.MulterError) {
      next(
        Object.assign(
          new Error(
            error.code === "LIMIT_FILE_SIZE"
              ? "Choose a photo smaller than 2 MB."
              : "Submit one product photo and one product record.",
          ),
          { status: error.code === "LIMIT_FILE_SIZE" ? 413 : 422 },
        ),
      );
      return;
    }
    next(error);
  });
export function productFields(body: any, multipart: boolean) {
  if (!multipart) return body;
  try {
    return JSON.parse(z.string().parse(body.product));
  } catch {
    fail(422, "Product details are missing or invalid.");
  }
}
export async function preparePhoto(file?: Express.Multer.File) {
  if (!file) fail(422, "Choose a product photo.");
  const type = await fileTypeFromBuffer(file.buffer).catch(() => undefined);
  if (!type || !["image/jpeg", "image/png", "image/webp"].includes(type.mime))
    fail(422, "Choose a JPEG, PNG or WebP image.");
  try {
    return await sharp(file.buffer, {
      limitInputPixels: 24_000_000,
      failOn: "warning",
    })
      .rotate()
      .resize({
        width: 1200,
        height: 1200,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    fail(
      422,
      "This photo could not be read. Choose a valid image under 24 megapixels.",
    );
  }
}
export async function storePhoto(bytes: Buffer, session: ClientSession) {
  const [photo] = await ProductPhoto.create([{ bytes }], { session });
  return "/api/v1/product-photos/" + photo._id;
}
