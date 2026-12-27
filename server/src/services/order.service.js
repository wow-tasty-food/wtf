import MenuItem from "../models/MenuItem.js";
import { ApiError } from "../utils/ApiError.js";
import { discountedPrice } from "../utils/pricing.js";
import {
  MAX_ORDER_LINES,
  MAX_QTY_PER_LINE,
  MAX_TOTAL_UNITS,
  MAX_ORDER_SUBTOTAL,
} from "../utils/orderLimits.js";

// Prices always come from the DB menu; discountPercent comes from
// owner Settings. Nothing price-like is ever read from the client.
export async function buildOrderItems(cartItems, discountPercent = 0) {
  // Merge duplicate item+variant lines before applying caps, so splitting
  // one item across many lines cannot bypass quantity limits.
  const merged = new Map();
  for (const c of cartItems) {
    const key = `${c.itemId}:${c.variantId}`;
    const prev = merged.get(key);
    merged.set(key, prev ? { ...prev, qty: prev.qty + c.qty } : { ...c });
  }
  cartItems = [...merged.values()];
  if (cartItems.length > MAX_ORDER_LINES) {
    throw new ApiError(400, `Too many different items (max ${MAX_ORDER_LINES})`);
  }
  const totalUnits = cartItems.reduce((sum, c) => sum + c.qty, 0);
  if (totalUnits > MAX_TOTAL_UNITS) {
    throw new ApiError(400, `Too many items in one order (max ${MAX_TOTAL_UNITS})`);
  }
  for (const c of cartItems) {
    if (c.qty > MAX_QTY_PER_LINE) {
      throw new ApiError(400, `Quantity per item is capped at ${MAX_QTY_PER_LINE}`);
    }
  }

  const ids = [...new Set(cartItems.map((c) => c.itemId))];
  const menuItems = await MenuItem.find({ _id: { $in: ids } });
  const byId = new Map(menuItems.map((m) => [m._id.toString(), m]));

  const items = [];
  for (const c of cartItems) {
    const m = byId.get(c.itemId);
    if (!m) throw new ApiError(400, "An item in your cart no longer exists");
    if (!m.isAvailable || m.isDeleted) throw new ApiError(400, `${m.name} is currently unavailable`);
    const v = m.variants.id(c.variantId);
    if (!v) throw new ApiError(400, `Invalid option for ${m.name}`);

    items.push({
      menuItem: m._id,
      variantId: v._id,
      name: m.name,
      variantLabel: v.label,
      price: v.price,
      qty: c.qty,
    });
  }

  const subtotal = items.reduce((sum, i) => sum + i.price * i.qty, 0);
  if (subtotal > MAX_ORDER_SUBTOTAL) {
    throw new ApiError(
      400,
      `Order value is capped at ₹${MAX_ORDER_SUBTOTAL} online — please call the shop for bulk orders`
    );
  }
  // Per-unit rounding (nearest ₹), summed — matches client display.
  const discountedSubtotal = items.reduce(
    (sum, i) => sum + discountedPrice(i.price, discountPercent) * i.qty, 0);
  return { items, subtotal, discount: subtotal - discountedSubtotal, discountedSubtotal };
}

export function generateOrderNumber() {
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `WTF-${ymd}-${rand}`;
}
