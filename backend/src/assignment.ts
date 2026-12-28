import flow from "../../shared/orderFlow.json" with { type: "json" };
import type { ClientSession } from "mongoose";
import { User, Order, Location, Store } from "./models.js";
import { fail } from "./auth.js";

export async function assignCourier(
  o: any,
  dispatcher: unknown,
  session: ClientSession,
  requested?: string,
) {
  const candidates = await User.find({
    role: "delivery",
    online: true,
    restricted: { $ne: true },
    ...(requested ? { _id: requested } : {}),
  })
    .sort("_id")
    .session(session);
  if (!candidates.length) fail(409, "No matching partner is online.");
  const load = await Order.aggregate([
    {
      $match: {
        status: {
          $in: flow.active,
        },
      },
    },
    { $group: { _id: "$partner", n: { $sum: 1 } } },
  ]).session(session);
  const counts = new Map(load.map((r) => [String(r._id), r.n]));
  const storeCode = o.store || "market";
  const store = await Store.findOne({ code: storeCode }).session(session);
  const nearby =
    !requested && store?.point
      ? await Location.aggregate([
          {
            $geoNear: {
              near: store.point,
              distanceField: "meters",
              spherical: true,
              key: "point",
              query: {
                simulated: { $ne: true },
                at: { $gte: new Date(Date.now() - 90000) },
              },
            },
          },
          {
            $lookup: {
              from: Order.collection.name,
              localField: "order",
              foreignField: "_id",
              as: "delivery",
            },
          },
          { $unwind: "$delivery" },
          {
            $match: {
              "delivery.status": {
                $in: flow.active,
              },
              $expr: { $eq: ["$partner", "$delivery.partner"] },
            },
          },
          { $group: { _id: "$partner", distance: { $min: "$meters" } } },
        ])
      : [];
  const distances = new Map(nearby.map((r) => [String(r._id), r.distance]));
  const eligible = candidates.filter(
    (p) =>
      (!p.deliveryStores?.length || p.deliveryStores.includes(storeCode)) &&
      (counts.get(String(p._id)) || 0) < (p.deliveryCapacity ?? 3),
  );
  if (!eligible.length)
    fail(409, "No available partner has capacity for this store.");
  eligible.sort(
    (a, b) =>
      (counts.get(String(a._id)) || 0) - (counts.get(String(b._id)) || 0) ||
      (distances.get(String(a._id)) ?? Infinity) -
        (distances.get(String(b._id)) ?? Infinity),
  );

  o.partner = eligible[0]._id;
  // Concurrent assignments to this partner must retry against the latest workload.
  await User.updateOne(
    { _id: o.partner },
    { $inc: { assignmentVersion: 1 } },
    { session },
  );
  await Location.deleteOne({ order: o._id }, { session });
  o.dispatcher = dispatcher;
  o.accepted = false;
  o.trackingStartedAt = new Date();
  o.trackingCompletedAt = undefined;
  o.estimatedArrival = undefined;
  o.lastLocationUpdate = undefined;
  o.distanceRemaining = undefined;
}
