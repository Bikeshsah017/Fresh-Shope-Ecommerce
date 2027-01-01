import { Router } from "express";
import mongoose from "mongoose";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { fileTypeFromBuffer } from "file-type";
import { auth, fail } from "./auth.js";
import { membership } from "./operations.js";
import { id } from "./catalog.js";
export const Attachment = mongoose.model(
  "Attachment",
  new mongoose.Schema(
    {
      room: { type: String, required: true, index: true },
      owner: mongoose.Schema.Types.ObjectId,
      bytes: { type: Buffer, select: false },
      mime: String,
    },
    { timestamps: true },
  ),
);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 2 * 1024 * 1024 },
});
export const attachments = Router();
attachments.post(
  "/conversations/:room/images",
  auth,
  rateLimit({ windowMs: 60000, limit: 12 }),
  async (req, res, next) => {
    await membership(String(req.params.room), res.locals.user);
    next();
  },
  upload.single("image"),
  async (req, res) => {
    if (!req.file) fail(422, "Image required.");
    const t = await fileTypeFromBuffer(req.file.buffer);
    if (!t || !["image/webp", "image/png", "image/jpeg"].includes(t.mime))
      fail(422, "Use a JPEG, PNG or WebP image.");
    const a = await Attachment.create({
      room: String(req.params.room),
      owner: res.locals.user._id,
      bytes: req.file.buffer,
      mime: t.mime,
    });
    res.status(201).json({ data: { id: a._id } });
  },
);
attachments.get("/images/:id", auth, async (req, res) => {
  const a = await Attachment.findById(id.parse(req.params.id)).select("+bytes");
  if (!a) fail(404, "Attachment unavailable.");
  await membership(a.room, res.locals.user);
  res.set("Cache-Control", "private, no-store").type(a.mime!).send(a.bytes);
});
