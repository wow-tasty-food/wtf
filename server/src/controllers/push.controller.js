import PushSubscription from "../models/PushSubscription.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { getPushConfig, sendTestPush } from "../services/push.service.js";

// All routes sit behind requireOwner (see owner.routes.js): a customer
// token gets 403, no token 401. The VAPID private key never leaves
// the server — only the public key is returned, to the owner only.

export const getPushConfigEndpoint = asyncHandler(async (req, res) => {
  const { configured, publicKey } = getPushConfig();
  res.json({
    success: true,
    configured,
    publicKey: configured ? publicKey : null,
  });
});

export const subscribePush = asyncHandler(async (req, res) => {
  const { configured } = getPushConfig();
  if (!configured) {
    throw new ApiError(
      503,
      "Push notifications are not configured on the server yet (VAPID keys missing)."
    );
  }
  const { endpoint, keys } = req.body;
  // Upsert by endpoint: re-enabling on the same phone updates keys
  // instead of creating a duplicate that would double-ring.
  const sub = await PushSubscription.findOneAndUpdate(
    { endpoint },
    {
      $set: {
        endpoint,
        keys,
        userAgent: String(req.headers["user-agent"] || "").slice(0, 300),
      },
    },
    { upsert: true, returnDocument: "after" }
  );
  res.status(201).json({ success: true, id: sub._id });
});

export const unsubscribePush = asyncHandler(async (req, res) => {
  await PushSubscription.deleteOne({ endpoint: req.body.endpoint });
  res.json({ success: true });
});

export const testPush = asyncHandler(async (req, res) => {
  const { configured } = getPushConfig();
  if (!configured) {
    throw new ApiError(
      503,
      "Push notifications are not configured on the server yet (VAPID keys missing)."
    );
  }
  const result = await sendTestPush();
  if (result.sent === 0) {
    throw new ApiError(
      400,
      "No device is subscribed yet — tap Enable notifications on the owner's phone first."
    );
  }
  res.json({ success: true, sent: result.sent });
});
