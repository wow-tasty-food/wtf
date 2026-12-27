import mongoose from "mongoose";

export const ORDER_STATUSES = [
  "pending", "accepted", "preparing", "out_for_delivery", "delivered", "cancelled", "rejected",
];

const orderItemSchema = new mongoose.Schema(
  {
    menuItem: { type: mongoose.Schema.Types.ObjectId, ref: "MenuItem", required: true },
    variantId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    variantLabel: { type: String, required: true },
    price: { type: Number, required: true },
    qty: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", required: true, index: true },
    orderNumber: { type: String, unique: true, required: true },
    items: { type: [orderItemSchema], validate: (v) => v.length > 0 },
    subtotal: { type: Number, required: true },
    deliveryFee: { type: Number, default: 0 },
    // Shop -> customer distance the delivery fee was calculated from.
    distanceKm: { type: Number, default: null },
    discount: { type: Number, default: 0 },
    // Discount snapshot at order time: later Settings changes must
    // never rewrite this order's bill or revenue. subtotal stays the
    // original (pre-discount) food subtotal.
    discountPercent: { type: Number, default: 0, min: 0, max: 90 },
    discountPurpose: { type: String, default: "", maxlength: 60 },
    originalSubtotal: { type: Number, default: 0 },
    total: { type: Number, required: true },
    address: {
      label: String,
      house: String,
      line1: { type: String, required: true },
      area: String,
      landmark: String,
      pincode: String,
      lat: Number,
      lng: Number,
    },
    whatsappNumber: { type: String, required: true },
    note: { type: String, default: "", maxlength: 300 },
    status: { type: String, enum: ORDER_STATUSES, default: "pending", index: true },
    statusHistory: [
      {
        status: String,
        at: { type: Date, default: Date.now },
        actor: { type: String, enum: ["customer", "owner", "system"], default: "system" },
        _id: false,
      },
    ],
    rejectionReason: { type: String, default: "", maxlength: 300 },
    // When COD cash was collected (set on delivery — revenue counts then).
    collectedAt: { type: Date, default: null },
    // Cash on Delivery is the only payment method. The owner delivers
    // the food himself and collects cash on delivery.
    paymentMethod: { type: String, enum: ["cod"], default: "cod" },
    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "pay_later"],
      default: "pay_later",
    },
  },
  { timestamps: true }
);

export default mongoose.model("Order", orderSchema);
