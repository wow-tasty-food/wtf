import { z } from "zod";

export const settingsSchema = z
  .object({
    shopName: z.string().trim().min(1).max(80).optional(),
    address: z.string().trim().max(300).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    isOpen: z.boolean().optional(),
    openHour: z.number().int().min(0).max(23).optional(),
    closeHour: z.number().int().min(1).max(24).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" })
  .refine(
    (v) => v.openHour === undefined || v.closeHour === undefined || v.closeHour > v.openHour,
    { message: "closeHour must be after openHour" }
  );

export const orderStatusSchema = z.object({
  status: z.enum([
    "accepted", "preparing", "out_for_delivery", "delivered", "rejected",
  ]),
  reason: z.string().trim().max(300).optional(),
});

const variant = z.object({
  label: z.string().trim().min(1).max(40),
  price: z.number().min(0).max(100000),
});

const menuFields = {
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional(),
  category: z.string().trim().min(1).max(50),
  image: z.string().trim().max(500).optional(),
  variants: z.array(variant).min(1).max(10),
  isAvailable: z.boolean().optional(),
  isVeg: z.boolean().optional(),
  isBestseller: z.boolean().optional(),
  sortOrder: z.number().int().min(-1000).max(10000).optional(),
  displayOrder: z.number().int().min(-1000).max(10000).optional(), // alias
};

export const menuCreateSchema = z.object(menuFields);

export const availabilitySchema = z.object({ isAvailable: z.boolean() });

// Custom orders: menu lines only (menuItem+variantId) + delivery fee.
// No source/type, customer details, note, discount or one-off items —
// unknown fields are stripped by zod, so old payloads stay harmless.
// Caps are enforced in the controller (orderLimits).
const customMenuLine = z.object({
  menuItem: z.string().min(1).max(64),
  variantId: z.string().min(1).max(64),
  qty: z.number().int().min(1).max(50),
});
export const customOrderCreateSchema = z.object({
  items: z.array(customMenuLine).min(1).max(20),
  deliveryFee: z.number().min(0).max(10000).optional(),
});
export const customOrderStatusSchema = z.object({
  // "completed" accepted for old clients; controller maps it to
  // cash_collected (and still enforces one-step transitions).
  status: z.enum(["pending", "served", "cash_collected", "completed"]),
});

// Expenses: item + rate + optional note, nothing else. Strict so a
// client-sent date/category/quantity is rejected, not silently stored
// — the business date is always today (IST), set by the server.
export const expenseCreateSchema = z.strictObject({
  item: z.string().trim().min(1).max(80),
  rate: z.number().min(0.01).max(100000),
  note: z.string().trim().max(300).optional(),
});
