import { sendNotification } from "web-push";
import PushSubscription from "../models/PushSubscription.js";

// Owner Web Push (lock-screen new-order alerts). VAPID keys come only
// from the environment — never commit them, never send the private key
// to the client or chat. Missing keys = feature off, orders unaffected.
//
// Note: web push cannot play a custom sound. The phone plays its own
// default notification sound on the lock screen (respecting silent
// mode / DND). The B soft chime is in-page only (client WebAudio).

export function getPushConfig() {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = (process.env.VAPID_SUBJECT || "").trim();
  return {
    configured: Boolean(publicKey && privateKey && subject),
    publicKey,
    privateKey,
    subject,
  };
}

// Anti-SSRF: the server POSTs to subscription endpoints, so only real
// browser push services are allowed — never an arbitrary URL.
const ALLOWED_HOSTS = new Set([
  "fcm.googleapis.com", // Chrome / Android
  "updates.push.services.mozilla.com", // Firefox
]);
const ALLOWED_SUFFIXES = [".push.apple.com", ".notify.windows.com"];

export function isAllowedPushEndpoint(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return (
    ALLOWED_HOSTS.has(host) ||
    ALLOWED_SUFFIXES.some((suffix) => host.endsWith(suffix))
  );
}

// Injectable sender so smoke tests can mock delivery (and failures)
// without a real push service. Production default is web-push.
let sender = null;
export function setPushSenderForTests(fn) {
  sender = fn;
}

async function defaultSender(subscription, payload) {
  const { publicKey, privateKey, subject } = getPushConfig();
  await sendNotification(
    { endpoint: subscription.endpoint, keys: subscription.keys },
    JSON.stringify(payload),
    {
      vapidDetails: { subject, publicKey, privateKey },
      TTL: 60 * 60, // a stale "new order" alert is useless after an hour
      urgency: "high",
    }
  );
}

// Send one payload to every owner device. Never throws: a push failure
// must not fail or delay a customer order. Expired subscriptions
// (404/410 from the push service) are deleted.
export async function sendPushToOwner(payload) {
  const { configured } = getPushConfig();
  if (!configured) return { configured: false, sent: 0, failed: 0, removed: 0 };

  let subscriptions;
  try {
    subscriptions = await PushSubscription.find({}).lean();
  } catch (err) {
    console.error("Web Push: could not load subscriptions", err?.message);
    return { configured: true, sent: 0, failed: 0, removed: 0 };
  }

  const send = sender || defaultSender;
  let sent = 0;
  let failed = 0;
  let removed = 0;
  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await send(sub, payload);
        sent += 1;
      } catch (err) {
        const status = err?.statusCode || err?.status;
        if (status === 404 || status === 410) {
          removed += 1;
          try {
            await PushSubscription.deleteOne({ endpoint: sub.endpoint });
          } catch {
            // Cleanup is best-effort; the next send retries it.
          }
        } else {
          failed += 1;
          console.error("Web Push: send failed", status || err?.message);
        }
      }
    })
  );
  return { configured: true, sent, failed, removed };
}

// New customer order -> lock-screen alert. Body carries items/total
// only — never the customer's phone or address.
export function buildNewOrderPayload(order) {
  const itemCount = (order.items || []).reduce((s, i) => s + (i.qty || 0), 0);
  return {
    title: "New order — WTF",
    body: `${itemCount} item${itemCount === 1 ? "" : "s"} · ₹${order.total} · Cash on Delivery`,
    tag: `wtf-order-${order._id}`,
    url: "/owner/orders",
  };
}

export function notifyOwnerNewOrder(order) {
  // Fire-and-forget from the order controller; sendPushToOwner itself
  // never rejects, this catch is belt-and-braces.
  return sendPushToOwner(buildNewOrderPayload(order)).catch((err) => {
    console.error("Web Push: new-order notify failed", err?.message);
    return { configured: true, sent: 0, failed: 1, removed: 0 };
  });
}

export function sendTestPush() {
  return sendPushToOwner({
    title: "WTF notifications are on 🔔",
    body: "New orders will ring on this phone, even when it is locked.",
    tag: "wtf-test-notification",
    url: "/owner/orders",
  });
}
