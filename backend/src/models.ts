import flow from "../../shared/orderFlow.json" with { type: "json" };
import mongoose, { Schema } from "mongoose";
const str = { type: String, required: true };
const ref = { type: Schema.Types.ObjectId, required: true };
const money = { type: Number, min: 0, required: true };
const roles = ["customer", "admin", "delivery", "warehouse", "dispatch", "support"];
function model(
  name: string,
  fields: Record<string, any>,
  indexes: [Record<string, any>, Record<string, any>?][] = [],
) {
  const s = new Schema(fields, { timestamps: true, versionKey: false });
  for (const [keys, opt] of indexes) s.index(keys, opt);
  return mongoose.model<any>(name, s);
}
export const User = model("User", {
  name: str,
  email: { ...str, unique: true },
  hash: { ...str, select: false },
  role: { type: String, enum: roles, default: "customer" },
  googleSub: { type: String, unique: true, sparse: true },
  businessPhone: {type:String,select:false},
  profileImage: String,
  restricted: Boolean,
  verified: { type: Boolean, default: false },
  promo: Boolean,
  online: Boolean,
  deliveryCapacity: { type: Number, default: 3 },
  deliveryStores: [String],
  assignmentVersion: Number,
  pushTokens: { type: [String], select: false },
});
export const Token = model(
  "Token",
  {
    user: ref,
    digest: { ...str, unique: true },
    kind: str,
    family: { type: String, index: true },
    expires: Date,
  },
  [[{ expires: 1 }, { expireAfterSeconds: 0 }]],
);
export const Banner = model("Banner", {
  position: { type: Number, unique: true },
  copy: [String],
});
export const ProductPhoto = model("ProductPhoto", { bytes: {type:Buffer,required:true} });
export const Product = model(
  "Product",
  {
    name: str,
    slug: { ...str, unique: true },
    description: str,
    category: str,
    parent: { type: Schema.Types.ObjectId, index: true },
    packRevision: { type: Number, select: false },
    sku: { ...str, unique: true },
    unit: str,
    price: money,
    original: money,
    image: { type: String, default: "" },
    images: [String],
    subcategory: String,
    origin: String,
    nutrition: Map,
    organic: Boolean,
    featured: Boolean,
    seasonal: Boolean,
    ingredients: [String],
    allergens: [String],
    active: { type: Boolean, default: true },
  },
  [[{ category: 1, price: 1 }], [{ name: "text" }]],
);
export const Batch = model(
  "InventoryBatch",
  {
    product: ref,
    store: str,
    code: str,
    qty: money,
    expires: { type: Date, required: true },
  },
  [
    [{ product: 1, store: 1, code: 1 }, { unique: true }],
    [{ product: 1, expires: 1 }],
  ],
);
export const Store = model(
  "Store",
  {
    code: { ...str, unique: true },
    name: str,
    postcodes: [String],
    point: { type: { type: String, default: "Point" }, coordinates: [Number] },
  },
  [[{ point: "2dsphere" }]],
);
export const Slot = model(
  "DeliverySlot",
  { label: str, start: Date, capacity: money, store: str },
  [[{ store: 1, start: 1 }, { unique: true }]],
);
export const Coupon = model("Coupon", {
  code: { ...str, unique: true },
  percent: money,
  minimum: money,
});
export const Basket = model("Cart", {
  user: { ...ref, unique: true },
  lines: [{ _id: false, product: ref, qty: money }],
  saved: [String],
  merges: [String],
});
export const Address = model(
  "Address",
  {
    store: String,
    user: ref,
    label: str,
    line: str,
    postcode: str,
    lat: Number,
    lng: Number,
    city: String,
    landmark: String,
    location: {
      type: new Schema({ type: String, coordinates: [Number] }, { _id: false }),
      default: undefined,
    },
  },
  [[{ location: "2dsphere" }]],
);
export const Order = model(
  "Order",
  {
    user: ref,
    key: str,
    items: [
      {
        _id: false,
        product: ref,
        name: str,
        unit: str,
        qty: money,
        image:String,sku:String,original:Number,
        price: money,
        category: String,
        allocations: [{ _id: false, batch: ref, qty: money }],
      },
    ],
    address: { type: Object, required: true },
    slot: ref,
    slotLabel: String,
    store: String,
    pickupLocation: Object,
    trackingStartedAt: Date,
    trackingCompletedAt: Date,
    lastLocationUpdate: Date,
    deliveryIssue: { type: String, select: false },
    distanceRemaining: Number,
    estimatedArrival: Date,
    slotEnd: Date,
    currency: { type: String, enum: ["INR", "NPR"] },
    contact: {type:Object,select:false},
    subtotal: money,
    discount: money,
    tax: money,
    fee: money,
    total: money,
    method: str,
    paid: Boolean,
    status: { ...str, enum: flow.states },
    partner: Schema.Types.ObjectId,
    accepted: Boolean,
    dispatcher: Schema.Types.ObjectId,
    packer:Schema.Types.ObjectId,
    paidAt:Date,
    notes: String,
    substitution: String,
    timeline: [
      { _id: false, status: String, at: Date, actor: Schema.Types.ObjectId },
    ],
    otpSalt: { type: String, select: false },
    otpHash: { type: String, select: false },
    otpExpires: Date,
    otpRenewedAt: Date,
    attempts: Number,
    gatewayId: String,
    paymentId: String,
    reserveUntil: Date,
  },
  [[{ user: 1, key: 1 }, { unique: true }], [{ partner: 1, status: 1 }]],
);
export const Notice = model("Notification", {
  eventKey: { type: String, unique: true, sparse: true },
  user: ref,
  text: str,
  read: Boolean,
});
export const Message = model(
  "Message",
  {
    room: str,
    sender: ref,
    name: str,
    clientId: str,
    text: String,
    attachment: Schema.Types.ObjectId,
    readBy: [String],
  },
  [
    [{ room: 1, sender: 1, clientId: 1 }, { unique: true }],
    [{ room: 1, createdAt: -1 }],
  ],
);
export const Ticket = model("SupportTicket", {
  user: ref,
  subject: str,
  body: str,
  status: str,
  priority: String,
  agent: Schema.Types.ObjectId,
  notes: [String],
});
export const Location = model(
  "DeliveryLocation",
  {
    order: { ...ref, unique: true },
    point: { type: { type: String, default: "Point" }, coordinates: [Number] },
    partner: Schema.Types.ObjectId,
    heading: Number,
    speed: Number,
    accuracy: Number,
    at: Date,
    simulated: Boolean,
  },
  [[{ at: 1 }, { expireAfterSeconds: 86400 }], [{ point: "2dsphere" }]],
);
export const LocationHistory = model(
  "DeliveryLocationHistory",
  {
    order: ref,
    partner: ref,
    point: { type: Object, required: true },
    accuracy: Number,
    heading: Number,
    speed: Number,
    at: Date,
    simulated: Boolean,
  },
  [
    [{ order: 1, partner: 1, at: 1 }, { unique: true }],
    [{ at: 1 }, { expireAfterSeconds: 86400 }],
  ],
);
export const Audit = model("AuditLog", {
  actor: ref,
  action: str,
  target: String,
});
export const Refund = model("Refund", {
  order: { ...ref, unique: true },
  user: ref,
  reason: str,
  mandatory: Boolean,
  status: str,
});
export const Webhook = model("PaymentEvent", {
  event: { ...str, unique: true },
});
export const Call = model("Call", {
  room: str,
  caller: ref,
  recipient: ref,
  callerSocket:{type:String,select:false},
  recipientSocket:{type:String,select:false},
  status: str,
  video: Boolean,
  ended: Date,
});
export const Review = model(
  "Review",
  { user: ref, product: ref, rating: money, body: str },
  [[{ user: 1, product: 1 }, { unique: true }]],
);
