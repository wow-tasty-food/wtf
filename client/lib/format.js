// Shared formatting + bill rules. Keep bill rules in sync with
// server/src/utils/pricing.js (server recalculates on order creation).

// Delivery: FREE within FREE_RADIUS_KM of the shop, otherwise
// ₹DELIVERY_PER_KM per km on the total distance. Payment is
// Cash on Delivery only. Server recalculates on order creation;
// shop coordinates come from GET /api/config (fallback below).
export const FREE_RADIUS_KM = 1.5;
export const DELIVERY_PER_KM = 12;
export const FALLBACK_SHOP = { lat: 22.5726, lng: 88.3639 }; // placeholder, server config wins

export const formatINR = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`;

const toRad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance in km between {lat,lng} points, or null. */
export function haversineKm(a, b) {
  if (!a || !b) return null;
  const [lat1, lng1, lat2, lng2] = [a.lat, a.lng, b.lat, b.lng].map(Number);
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return null;
  const h =
    Math.sin(toRad(lat2 - lat1) / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function deliveryFeeForDistance(distanceKm, freeRadiusKm = FREE_RADIUS_KM, perKmRate = DELIVERY_PER_KM) {
  if (distanceKm == null || !Number.isFinite(distanceKm)) return null;
  return distanceKm <= freeRadiusKm ? 0 : Math.round(distanceKm * perKmRate);
}

/**
 * Bill preview. Without a distance (cart stage, no address picked yet)
 * deliveryFee is null and total is just the subtotal — checkout fills
 * in the real fee once an address with a map pin is selected.
 */
/**
 * Discounted unit price, nearest rupee — identical formula to
 * server/src/utils/pricing.js so displayed = charged.
 */
export function discountedPrice(price, percent) {
  const pct = Number.isInteger(percent) ? Math.min(90, Math.max(0, percent)) : 0;
  return Math.round((Number(price) || 0) * (100 - pct) / 100);
}

/** Discount amount for cart lines: per-unit rounding, summed (server rule). */
export function discountForItems(items, percent) {
  if (!percent) return 0;
  return items.reduce(
    (sum, i) => sum + (i.price - discountedPrice(i.price, percent)) * i.qty, 0);
}

export function calculateBill(subtotal, distanceKm = null, rates = {}, discount = 0) {
  const deliveryFee = deliveryFeeForDistance(
    distanceKm,
    rates.freeRadiusKm ?? FREE_RADIUS_KM,
    rates.perKmRate ?? DELIVERY_PER_KM
  );
  return { deliveryFee, discount, total: subtotal + (deliveryFee ?? 0) - discount };
}

export const formatKm = (km) =>
  km == null ? "" : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;

export const OPEN_HOUR = 11;

/** 17 -> "5 PM", 11 -> "11 AM", 24 -> "12 AM" */
export const formatHour = (h) => {
  const hour = ((h % 24) + 24) % 24;
  const suffix = hour < 12 ? "AM" : "PM";
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return `${display} ${suffix}`;
};
export const CLOSE_HOUR = 22;

/**
 * Is WTF open right now (Asia/Kolkata)? Defaults 11 AM – 10 PM;
 * shop settings from GET /api/config (manual Closed toggle + owner-set
 * hours) override when provided. Server enforces the same on ordering.
 */
export function isOpenNow(date = new Date(), shop = null) {
  if (shop && shop.isOpen === false) return false;
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      hourCycle: "h23",
    }).format(date)
  );
  const open = Number.isInteger(shop?.openHour) ? shop.openHour : OPEN_HOUR;
  const close = Number.isInteger(shop?.closeHour) ? shop.closeHour : CLOSE_HOUR;
  return hour >= open && hour < close;
}

export const ORDER_STEPS = [
  { key: "pending", label: "Pending" },
  { key: "accepted", label: "Accepted" },
  { key: "preparing", label: "Preparing" },
  { key: "out_for_delivery", label: "Out for delivery" },
  { key: "delivered", label: "Delivered" },
];

export const statusLabel = (status) =>
  ({
    pending: "Pending",
    accepted: "Accepted",
    preparing: "Preparing",
    out_for_delivery: "Out for delivery",
    delivered: "Delivered",
    cancelled: "Cancelled",
    rejected: "Rejected",
  })[status] || status;

export function formatDateTime(iso) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function addressLine(a) {
  if (!a) return "";
  return [a.house, a.line1, a.area, a.pincode].filter(Boolean).join(", ");
}

export const CATEGORY_META = {
  Coffee: { emoji: "☕", gradient: "from-amber-700 to-yellow-500" },
  Noodles: { emoji: "🍜", gradient: "from-orange-600 to-amber-400" },
  Rolls: { emoji: "🌯", gradient: "from-red-600 to-orange-400" },
  "Fried Items": { emoji: "🍗", gradient: "from-yellow-600 to-red-500" },
  Drinks: { emoji: "🍹", gradient: "from-cyan-500 to-blue-600" },
  Momo: { emoji: "🥟", gradient: "from-rose-500 to-orange-400" },
};

export const categoryMeta = (name) =>
  CATEGORY_META[name] || { emoji: "🍽️", gradient: "from-orange-500 to-amber-400" };
