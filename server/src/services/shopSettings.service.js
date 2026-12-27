import ShopSettings from "../models/ShopSettings.js";
import { getShopLocation } from "../utils/pricing.js";
import { OPEN_HOUR, CLOSE_HOUR } from "../utils/businessHours.js";

// Defaults come from SHOP_* env, falling back to the Esplanade
// placeholder pin until Amit sets the real shop location in settings.
export function defaultShopSettings() {
  const shop = getShopLocation();
  return {
    shopName: shop.name,
    address: shop.address,
    lat: shop.lat,
    lng: shop.lng,
    isOpen: true,
    openedAt: null,
    openHour: OPEN_HOUR,
    closeHour: CLOSE_HOUR,
    discountPercent: 0,
    discountPurpose: "",
  };
}

const normalize = (doc) => {
  const s = doc?.toObject ? doc.toObject() : doc;
  const d = defaultShopSettings();
  return {
    shopName: s?.shopName || d.shopName,
    address: s?.address ?? d.address,
    lat: Number.isFinite(s?.lat) ? s.lat : d.lat,
    lng: Number.isFinite(s?.lng) ? s.lng : d.lng,
    isOpen: s?.isOpen !== false,
    openedAt: s?.openedAt ? new Date(s.openedAt) : null,
    openHour: Number.isInteger(s?.openHour) ? s.openHour : d.openHour,
    closeHour: Number.isInteger(s?.closeHour) ? s.closeHour : d.closeHour,
    discountPercent: Number.isInteger(s?.discountPercent) ? s.discountPercent : 0,
    discountPurpose: typeof s?.discountPurpose === "string" ? s.discountPurpose : "",
    updatedAt: s?.updatedAt || null,
  };
};

// Short in-memory cache: config is read on every page load and order.
// Invalidated immediately on owner PATCH.
let cache = null;
let cacheAt = 0;
const CACHE_MS = 15_000;

export async function getShopSettings() {
  if (cache && Date.now() - cacheAt < CACHE_MS) return cache;
  let doc = await ShopSettings.findOne({ key: "shop" });
  if (!doc) {
    try {
      doc = await ShopSettings.create({ key: "shop", ...defaultShopSettings() });
    } catch {
      // Lost a create race (unique key) — read the winner.
      doc = await ShopSettings.findOne({ key: "shop" });
    }
  }
  cache = normalize(doc);
  cacheAt = Date.now();
  return cache;
}

export async function updateShopSettings(patch) {
  const current = await getShopSettings(); // ensure singleton exists (seeded)
  // Reopening starts a fresh shop session: custom-order tabs clear
  // (previous session lives in History). Saving settings while already
  // open does NOT reset the session.
  if (patch.isOpen === true && current.isOpen === false) {
    patch = { ...patch, openedAt: new Date() };
  }
  const doc = await ShopSettings.findOneAndUpdate(
    { key: "shop" },
    { $set: patch },
    { returnDocument: "after", runValidators: true }
  );
  cache = normalize(doc);
  cacheAt = Date.now();
  return cache;
}

