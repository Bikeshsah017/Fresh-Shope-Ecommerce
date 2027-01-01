import { Slot } from "./models.js";

const nepalOffset = (5 * 60 + 45) * 60_000;
const displayDate = new Intl.DateTimeFormat("en-NP", {
  day: "numeric",
  month: "short",
  timeZone: "Asia/Kathmandu",
});

export function marketSchedule(now: Date) {
  // Work in Nepal calendar days even when the API host runs in UTC.
  const local = new Date(now.getTime() + nepalOffset);
  local.setUTCHours(9, 0, 0, 0);
  return Array.from({ length: 7 }, () => {
    local.setUTCDate(local.getUTCDate() + 1);
    const start = new Date(local.getTime() - nepalOffset);
    return {
      store: "market",
      start,
      label: displayDate.format(start) + " · 9 AM – 12 PM",
      capacity: 40,
    };
  });
}

export async function ensureMarketSlots(now = new Date()) {
  const schedule = marketSchedule(now);
  // Include full slots. Capacity zero is a reservation state, not a missing slot.
  const legacyDelay = 15 * 60_000;
  const existing = await Slot.find({
    store: "market",
    start: {
      $in: schedule.flatMap(({ start }) => [
        start,
        new Date(+start + legacyDelay),
      ]),
    },
  })
    .select("start label")
    .lean<{ start: Date; label?: string }[]>();
  const starts = new Set(existing.map((slot) => +slot.start));
  // Older installations stored 9 AM slots fifteen minutes later.
  for (const slot of existing) {
    if (slot.label?.includes("9 AM")) starts.add(+slot.start - legacyDelay);
  }
  const missing = schedule.filter((slot) => !starts.has(+slot.start));
  if (!missing.length) return;
  // The unique (store, start) index and insert-only values protect concurrent checkouts.
  await Slot.bulkWrite(
    missing.map(({ store, start, label, capacity }) => ({
      updateOne: {
        filter: { store, start },
        update: {
          $setOnInsert: { label, capacity, createdAt: now, updatedAt: now },
        },
        timestamps: false,
        upsert: true,
      },
    })),
  );
}
