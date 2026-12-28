// Shared bill rules — keep in sync with client/lib/format.js.
// Delivery: FREE within FREE_RADIUS_KM of the shop, otherwise
// ₹PER_KM_RATE per km on the TOTAL distance (rounded to whole rupees).
// Payment is Cash on Delivery only. Owner-set shop-wide discount %
// applies to food only (never the delivery fee).
import { MAX_DELIVERY_RADIUS_KM } from "./orderLimits.js";

export const FREE_RADIUS_KM = 1.5;
export const PER_KM_RATE = 12;

// Placeholder shop location (Esplanade, Kolkata), used only to seed
// ShopSettings on first read (or via SHOP_* in server/.env). After that
// the owner-set pin in settings wins — delivery fees measure from there.
export const PLACEHOLDER_SHOP = {
  name: "WTF — Wow Tasty Food",
  address: "Esplanade, Kolkata (placeholder — owner to set real address)",
  lat: 22.5726,
  lng: 88.3639,
};

export function getShopLocation() {
  const lat = Number(process.env.SHOP_LAT);
  const lng = Number(process.env.SHOP_LNG);
  const hasPin =
    Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
  return {
    name: process.env.SHOP_NAME || PLACEHOLDER_SHOP.name,
    address: process.env.SHOP_ADDRESS || PLACEHOLDER_SHOP.address,
    lat: hasPin ? lat : PLACEHOLDER_SHOP.lat,
    lng: hasPin ? lng : PLACEHOLDER_SHOP.lng,
  };
}

// settings (optional) is the owner-edited ShopSettings record; without
// it we fall back to env/placeholder. Shape stays stable for the client.
export function shopConfig(settings = null) {
  const fallback = getShopLocation();
  const shop = settings
    ? {
        name: settings.shopName || fallback.name,
        address: settings.address ?? fallback.address,
        lat: settings.lat,
        lng: settings.lng,
        isOpen: settings.isOpen !== false,
        openedAt: settings.openedAt || null,
        openHour: settings.openHour,
        closeHour: settings.closeHour,
      }
    : { ...fallback, isOpen: true, openHour: 11, closeHour: 22 };
  return {
    shop,
    discount: {
      percent: Number.isInteger(settings?.discountPercent) ? settings.discountPercent : 0,
      purpose: settings?.discountPurpose || "",
    },
    delivery: { freeRadiusKm: FREE_RADIUS_KM, perKmRate: PER_KM_RATE, maxRadiusKm: MAX_DELIVERY_RADIUS_KM },
    payment: { methods: ["cod"] }, // Cash on Delivery only
  };
}

const toRad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance in km between {lat,lng} points, or null if invalid. */
export function haversineKm(a, b) {
  if (!a || !b) return null;
  const lat1 = Number(a.lat), lng1 = Number(a.lng);
  const lat2 = Number(b.lat), lng2 = Number(b.lng);
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return null;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function deliveryFeeForDistance(distanceKm) {
  if (distanceKm == null || !Number.isFinite(distanceKm)) return null;
  if (distanceKm <= FREE_RADIUS_KM) return 0;
  return Math.round(distanceKm * PER_KM_RATE);
}

/**
 * Discounted unit price, rounded to the nearest rupee. Client
 * (lib/format.js) uses the identical formula so displayed prices
 * always match what the server charges.
 */
export function discountedPrice(price, percent) {
  const pct = Number.isInteger(percent) ? Math.min(90, Math.max(0, percent)) : 0;
  return Math.round((Number(price) || 0) * (100 - pct) / 100);
}

/**
 * Bill for an original (pre-discount) subtotal delivered
 * `distanceKm` from the shop. `discount` is the server-computed
 * discount amount (per-unit rounding, summed) — never client-sent.
 * distanceKm must be a number (controller requires a map pin first).
 */
export function calculateBill(subtotal, distanceKm, discount = 0) {
  const deliveryFee = deliveryFeeForDistance(distanceKm);
  return {
    distanceKm: distanceKm == null ? null : Math.round(distanceKm * 100) / 100,
    deliveryFee,
    discount,
    total: subtotal + (deliveryFee ?? 0) - discount,
  };
}
