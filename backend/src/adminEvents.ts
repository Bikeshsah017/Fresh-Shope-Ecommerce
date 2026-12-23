import type mongoose from "mongoose";
import {
  Order,
  Refund,
  Ticket,
  User,
  Notice,
  Batch,
  Product,
} from "./models.js";
import { active } from "./orders.js";

export function adminEvents() {
  async function publish(key: string, text: string) {
    const admins = await User.find({ role: "admin", restricted: { $ne: true } })
      .select("_id")
      .lean();
    if (admins.length)
      await Notice.bulkWrite(
        admins.map((u) => ({
          updateOne: {
            filter: { eventKey: key + ":" + u._id },
            update: { $setOnInsert: { text, user: u._id, read: false } },
            upsert: true,
          },
        })),
      );
  }
  const streams = [Order, Refund, Ticket].map((model) => {
    const stream = model.watch(
      [
        {
          $match: {
            $or: [
              { operationType: "insert" },
              { "updateDescription.updatedFields.status": { $exists: true } },
              ...(model === Order
                ? [
                    {
                      "updateDescription.updatedFields.partner": {
                        $exists: true,
                      },
                    },
                  ]
                : []),
            ],
          },
        },
      ],
      { fullDocument: "updateLookup" },
    );
    stream.on("change", (e: any) => {
      const doc = e.fullDocument;
      if (!doc) return;
      void publish(
        model.modelName + ":" + e._id._data,
        model.modelName +
          " #" +
          String(doc._id).slice(-8) +
          " · " +
          (doc.status || "Created") +
          (model === Order && doc.paid ? " · Paid" : ""),
      ).catch(() => console.error("Admin notification deferred"));
    });
    stream.on("error", () =>
      console.error("Admin notification stream interrupted"),
    );
    return stream;
  });
  let running = false;
  async function alerts() {
    if (running) return;
    running = true;
    try {
      const now = new Date(),
        day = now.toISOString().slice(0, 10);
      const [orders, expiring, low] = await Promise.all([
        Order.find({
          status: { $in: active },
          $or: [
            { slotEnd: { $lt: now } },
            { lastLocationUpdate: { $lt: new Date(+now - 90000) } },
            {
              lastLocationUpdate: null,
              trackingStartedAt: { $lt: new Date(+now - 90000) },
            },
          ],
        })
          .select("slotEnd lastLocationUpdate")
          .lean<{ _id: mongoose.Types.ObjectId; slotEnd?: Date }[]>(),
        Batch.countDocuments({
          qty: { $gt: 0 },
          expires: { $gt: now, $lte: new Date(+now + 3 * 86400000) },
        }),
        Product.aggregate([
          { $match: { active: true } },
          {
            $lookup: {
              from: Batch.collection.name,
              localField: "_id",
              foreignField: "product",
              pipeline: [
                { $match: { expires: { $gt: now } } },
                { $group: { _id: null, qty: { $sum: "$qty" } } },
              ],
              as: "batches",
            },
          },
          {
            $match: {
              $expr: {
                $lt: [{ $ifNull: [{ $first: "$batches.qty" }, 0] }, 10],
              },
            },
          },
          { $count: "count" },
        ]),
      ]);
      if (expiring)
        await publish(
          "expiry:" + day,
          expiring + " stock batches expire within three days.",
        );
      if (low.length)
        await publish(
          "stock:" + day,
          low[0].count + " products have fewer than ten units available.",
        );
      for (const o of orders) {
        const delayed = o.slotEnd && o.slotEnd < now;
        await publish(
          "delivery:" + o._id + ":" + day + ":" + Boolean(delayed),
          "Delivery #" +
            String(o._id).slice(-8) +
            (delayed ? " is overdue." : " is awaiting a fresh location."),
        );
      }
    } catch {
      console.error("Admin alerts deferred");
    } finally {
      running = false;
    }
  }
  const timer = setInterval(() => void alerts(), 60000);
  return async () => {
    clearInterval(timer);
    await Promise.all(streams.map((s) => s.close()));
  };
}
