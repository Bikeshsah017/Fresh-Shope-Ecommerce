import mongoose from "mongoose";
import { Attachment } from "./attachments.js";
import type { Server as Http } from "node:http";
import { Server } from "socket.io";
import { z } from "zod";
import { createHmac } from "node:crypto";
import { identify, fail } from "./auth.js";
import { origins, prod } from "./config.js";
import { membership } from "./operations.js";
import { id } from "./catalog.js";
import { active } from "./orders.js";
import {
  Call,
  Location,
  LocationHistory,
  Message,
  Notice,
  Order,
} from "./models.js";
export function sockets(server: Http) {
  const io = new Server(server, {
    cors: { origin: origins, credentials: true },
    maxHttpBufferSize: 100000,
    allowRequest: (req, cb) =>
      cb(null, !req.headers.origin || origins.includes(req.headers.origin)),
  });
  io.use(async (s, next) => {
    try {
      s.data.u = await identify(s.handshake.auth.access);
      next();
    } catch {
      next(Error("Sign in required."));
    }
  });
  io.on("connection", (s) => {
    const uid = String(s.data.u._id);
    s.join("user:" + uid);
    const disconnect = setTimeout(() => s.disconnect(true), 900000);
    async function closeDisconnectedCalls() {
      const filter = {
        status: { $in: ["ringing", "active"] },
        $or: [{ callerSocket: s.id }, { recipientSocket: s.id }],
      };
      for (const call of await Call.find(filter)) {
        const ended = await Call.findOneAndUpdate(
          { ...filter, _id: call._id },
          { status: "ended", ended: new Date() },
        );
        if (ended)
          io.to("user:" + call.caller)
            .to("user:" + call.recipient)
            .emit("call:end", { id: String(call._id) });
      }
    }
    s.on("disconnect", () => {
      clearTimeout(disconnect);
      void closeDisconnectedCalls().catch(() =>
        console.error("Call cleanup failed"),
      );
    });
    let windowAt = Date.now(),
      count = 0;
    function event(name: string, handler: (v: any, u: any) => Promise<any>) {
      s.on(name, async (raw, ack) => {
        try {
          if (Date.now() - windowAt > 60000) {
            count = 0;
            windowAt = Date.now();
          }
          if (++count > 240) fail(429, "Slow down.");
          const u = await identify(s.handshake.auth.access);
          const data = await handler(raw, u);
          if (typeof ack === "function") ack({ ok: true, data });
        } catch (e: any) {
          if (typeof ack === "function")
            ack({ ok: false, error: e.status ? e.message : "Event rejected." });
        }
      });
    }
    event("room:presence", async (raw, u) => {
      const list = await membership(z.string().max(60).parse(raw.room), u);
      const peer = list.find((v) => v !== uid);
      return peer
        ? (await io.in("user:" + peer).fetchSockets()).length > 0
        : false;
    });
    event("message:send", async (raw, u) => {
      const v = z
        .object({
          room: z.string().max(60),
          clientId: z.string().uuid(),
          text: z.string().trim().max(3000),
          attachment: id.optional(),
        })
        .parse(raw);
      const list = await membership(v.room, u);
      if (!v.text && !v.attachment) fail(422, "Enter a message.");
      if (
        v.attachment &&
        !(await Attachment.exists({
          _id: v.attachment,
          room: v.room,
          owner: u._id,
        }))
      )
        fail(403, "Attachment unavailable.");
      const m = await Message.findOneAndUpdate(
        { room: v.room, sender: u._id, clientId: v.clientId },
        { $setOnInsert: { ...v, name: u.name, readBy: [uid] } },
        { upsert: true, returnDocument: "after" },
      );
      for (const p of list) io.to("user:" + p).emit("message:new", m);
      for (const peer of list.filter((p) => p !== uid))
        await Notice.updateOne(
          { eventKey: "message-" + m._id + "-" + peer },
          { $setOnInsert: { user: peer, text: "New conversation message." } },
          { upsert: true },
        );
      return m;
    });
    for (const name of ["message:read", "message:typing"])
      event(name, async (raw, u) => {
        const room = z.string().max(60).parse(raw.room);
        const list = await membership(room, u);
        if (name === "message:read")
          await Message.updateMany(
            { room, readBy: { $ne: uid } },
            { $addToSet: { readBy: uid } },
          );
        for (const p of list.filter((p) => p !== uid))
          io.to("user:" + p).emit(name, { room, user: uid });
      });
    function room(order: any) {
      return "delivery:" + order._id + ":" + order.partner;
    }
    event("tracking:subscribe", async (raw, u) => {
      const order = await Order.findOne({
        _id: id.parse(raw.deliveryId),
        status: { $in: active },
      });
      if (
        !order ||
        (!["admin", "warehouse", "dispatch"].includes(u.role) &&
          ![String(order.user), String(order.partner)].includes(uid))
      )
        fail(403, "Tracking unavailable.");
      await s.join(room(order));
      return true;
    });
    event("tracking:unsubscribe", async (raw) => {
      const prefix = "delivery:" + id.parse(raw.deliveryId) + ":";
      for (const r of s.rooms) if (r.startsWith(prefix)) await s.leave(r);
      return true;
    });
    async function publish(raw: any, u: any) {
      const v = z
        .object({
          order: id,
          lat: z.number().min(-90).max(90),
          lng: z.number().min(-180).max(180),
          heading: z.number().min(0).max(360).nullish(),
          speed: z.number().min(0).max(300).nullish(),
          accuracy: z.number().min(0).max(5000),
          at: z.number().int(),
          simulated: z.boolean().default(false),
        })
        .parse(raw);
      if (Math.abs(Date.now() - v.at) > 120000 || (v.simulated && prod))
        fail(400, "Invalid location sample.");
      if (u.role !== "delivery") fail(403, "Delivery unavailable.");
      const result = await mongoose.connection.transaction(async (session) => {
        const o = await Order.findOne({
          _id: v.order,
          partner: u._id,
          status: { $in: active },
        }).session(session);
        if (!o || u.role !== "delivery") fail(403, "Delivery unavailable.");
        const previous = await Location.findOne({ order: o._id }).session(
          session,
        );
        if (previous && previous.at.getTime() >= v.at) return null;
        if (previous && Date.now() - previous.updatedAt.getTime() < 1000)
          return null;
        o.lastLocationUpdate = new Date(v.at);
        await o.save({ session });
        const l = await Location.findOneAndUpdate(
          {
            order: o._id,
            $or: [{ at: { $lt: new Date(v.at) } }, { at: null }],
          },
          {
            $set: {
              point: { type: "Point", coordinates: [v.lng, v.lat] },
              at: new Date(v.at),
              partner: u._id,
              heading: v.heading ?? null,
              speed: v.speed ?? null,
              accuracy: v.accuracy,
              simulated: v.simulated,
            },
          },
          { upsert: true, returnDocument: "after", session },
        );
        await LocationHistory.create(
          [
            {
              order: o._id,
              partner: u._id,
              point: l.point,
              at: l.at,
              accuracy: l.accuracy,
              heading: l.heading,
              speed: l.speed,
              simulated: l.simulated,
            },
          ],
          { session },
        );
        return { o, l };
      });
      if (!result) return true;
      const { o, l } = result;
      io.to(room(o)).emit("delivery:location:received", l);
      for (const p of [o.user, o.partner])
        io.to("user:" + p).emit("tracking:point", l);
      return true;
    }
    event("tracking:update", publish);
    event("delivery:location:update", (v, u) =>
      publish(
        {
          order: v.deliveryId,
          lat: v.latitude,
          lng: v.longitude,
          accuracy: v.accuracy,
          at: v.timestamp,
          speed: v.speed,
          heading: v.heading,
          simulated: v.simulated,
        },
        u,
      ),
    );
    event("rtc:config", async () => {
      const iceServers: any[] = [];
      if (process.env.STUN_URL) iceServers.push({ urls: process.env.STUN_URL });
      if (process.env.TURN_URL && process.env.TURN_SECRET) {
        const username = Math.floor(Date.now() / 1000 + 3600) + ":" + uid;
        iceServers.push({
          urls: process.env.TURN_URL,
          username,
          credential: createHmac("sha1", process.env.TURN_SECRET)
            .update(username)
            .digest("base64"),
        });
      }
      return iceServers;
    });
    event("call:invite", async (raw, u) => {
      const v = z
        .object({ room: z.string().max(60), video: z.boolean() })
        .parse(raw);
      const list = await membership(v.room, u);
      const recipient = list.find((p) => p !== uid);
      if (!recipient) fail(409, "Waiting for an assigned participant.");
      if (
        await Call.exists({
          $or: [{ caller: { $in: list } }, { recipient: { $in: list } }],
          status: { $in: ["ringing", "active"] },
          updatedAt: { $gt: new Date(Date.now() - 3600000) },
        })
      )
        fail(409, "Participant is busy.");
      const c = await Call.create({
        ...v,
        caller: u._id,
        callerSocket: s.id,
        recipient,
        status: "ringing",
      });
      const invite = {
        _id: c._id,
        room: c.room,
        video: c.video,
        caller: c.caller,
        recipient: c.recipient,
        status: c.status,
        createdAt: c.createdAt,
      };
      if (!s.connected) {
        await closeDisconnectedCalls();
        return;
      }
      io.to("user:" + recipient).emit("call:invite", invite);
      const timer = setTimeout(async () => {
        const missed = await Call.findOneAndUpdate(
          { _id: c._id, status: "ringing" },
          { status: "missed", ended: new Date() },
        );
        if (missed)
          await Notice.create({
            user: recipient,
            text: "Missed call in your conversation.",
          });
        if (missed)
          for (const p of list)
            io.to("user:" + p).emit("call:end", { id: c._id });
      }, 30000);
      timer.unref();
      return invite;
    });
    for (const name of [
      "call:accept",
      "call:reject",
      "call:end",
      "webrtc:offer",
      "webrtc:answer",
      "webrtc:ice-candidate",
    ])
      event(name, async (raw, u) => {
        const c = await Call.findOne({
          _id: id.parse(raw.id),
          $or: [{ caller: u._id }, { recipient: u._id }],
          status: { $in: ["ringing", "active"] },
        });
        if (!c) fail(403, "Call unavailable.");
        const list = await membership(c.room, u);
        if (
          name === "call:accept" ||
          name === "call:reject" ||
          name === "call:end"
        ) {
          const answer = name !== "call:end";
          if (answer && (String(c.recipient) !== uid || c.status !== "ringing"))
            fail(403, "Call unavailable.");
          const update =
            name === "call:accept"
              ? { status: "active", recipientSocket: s.id }
              : { status: answer ? "rejected" : "ended", ended: new Date() };
          const result = await Call.updateOne(
            {
              _id: c._id,
              status: answer ? "ringing" : { $in: ["ringing", "active"] },
            },
            update,
          );
          if (!result.matchedCount) fail(409, "Call already ended.");
          if (!s.connected) {
            await closeDisconnectedCalls();
            return;
          }
        } else if (c.status !== "active")
          fail(409, "Call has not been accepted.");
        for (const p of list.filter((p) => p !== uid))
          io.to("user:" + p).emit(name, {
            id: String(c._id),
            room: c.room,
            payload: raw.payload,
          });
      });
  });
  const watch = Notice.watch([{ $match: { operationType: "insert" } }], {
    fullDocument: "updateLookup",
  });
  watch.on("change", (e: any) => {
    if (e.fullDocument)
      io.to("user:" + e.fullDocument.user).emit("notification", e.fullDocument);
  });
  watch.on("error", () => console.error("Notification stream interrupted"));
  const orderWatch = Order.watch(
    [
      {
        $match: {
          $or: [
            { "updateDescription.updatedFields.status": { $exists: true } },
            { "updateDescription.updatedFields.partner": { $exists: true } },
          ],
        },
      },
    ],
    { fullDocument: "updateLookup" },
  );
  orderWatch.on("change", (e: any) => {
    const o = e.fullDocument;
    if (!o) return;
    const msg = { deliveryId: String(o._id), status: o.status };
    const prefix = "delivery:" + o._id + ":";
    io.to("user:" + o.user).emit("delivery:status:update", msg);
    if (o.partner)
      io.to("user:" + o.partner).emit("delivery:status:update", msg);
    for (const name of io.sockets.adapter.rooms.keys())
      if (name.startsWith(prefix)) {
        io.local.to(name).emit("delivery:status:update", msg);
        if (!active.includes(o.status) || name !== prefix + o.partner) {
          io.local.to(name).emit("delivery:tracking:stopped", msg);
          io.local.in(name).socketsLeave(name);
        }
      }
  });
  orderWatch.on("error", () =>
    console.error("Delivery status stream interrupted"),
  );
  return { io, watch, orderWatch };
}
