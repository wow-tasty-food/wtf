import mongoose from "mongoose";

// One row per owner device/browser that enabled Web Push. The endpoint
// is issued by the browser's push service (FCM for Android Chrome);
// keys are the subscription's encryption keys. No customer data here.
const pushSubscriptionSchema = new mongoose.Schema(
  {
    endpoint: { type: String, required: true, unique: true, maxlength: 2048 },
    keys: {
      p256dh: { type: String, required: true, maxlength: 256 },
      auth: { type: String, required: true, maxlength: 128 },
    },
    userAgent: { type: String, default: "", maxlength: 300 },
  },
  { timestamps: true }
);

export default mongoose.model("PushSubscription", pushSubscriptionSchema);
