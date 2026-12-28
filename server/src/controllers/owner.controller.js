import Order from "../models/Order.js";
import MenuItem from "../models/MenuItem.js";
import CustomOrder from "../models/CustomOrder.js";
import Expense from "../models/Expense.js";
import {
  MAX_ORDER_LINES, MAX_QTY_PER_LINE, MAX_TOTAL_UNITS, MAX_ORDER_SUBTOTAL,
} from "../utils/orderLimits.js";
import { ApiError } from "../utils/ApiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  getShopSettings,
  updateShopSettings,
} from "../services/shopSettings.service.js";
import { businessDayStart } from "../utils/businessHours.js";

// ---- Shop settings ---------------------------------------------------------
export const getSettings = asyncHandler(async (req, res) => {
  res.json({ success: true, settings: await getShopSettings() });
});

export const patchSettings = asyncHandler(async (req, res) => {
  const current = await getShopSettings();
  const merged = { ...current, ...req.body };
  if (merged.closeHour <= merged.openHour) {
    throw new ApiError(400, "closeHour must be after openHour");
  }
  // Purpose required while discount is on. Only enforced when the patch
  // touches discount fields, so unrelated settings saves aren't blocked
  // by a legacy discount saved before this rule.
  const touchesDiscount =
    req.body.discountPercent !== undefined || req.body.discountPurpose !== undefined;
  if (
    touchesDiscount &&
    merged.discountPercent > 0 &&
    !String(merged.discountPurpose || "").trim()
  ) {
    throw new ApiError(400, "Discount purpose is required when discount is on");
  }
  const settings = await updateShopSettings(req.body);
  res.json({ success: true, settings });
});

// ---- Order desk ------------------------------------------------------------
// Owner tabs: New / Completed / Rejected only. "New" holds every
// in-progress order (pending -> out for delivery) so an accepted order
// stays in the same tab while the owner tracks it with the stepper.
// "active" is a backward-compatible alias for "new".
const FILTERS = {
  new: ["pending", "accepted", "preparing", "out_for_delivery"],
  active: ["pending", "accepted", "preparing", "out_for_delivery"],
  completed: ["delivered"],
  rejected: ["rejected", "cancelled"],
};
const IN_PROGRESS = ["accepted", "preparing", "out_for_delivery"];

// Current shop session start: openedAt (set on Closed -> Open, so
// reopening gives fresh tabs) or the shop-day start IST if unset/stale.
async function sessionStart() {
  const settings = await getShopSettings();
  const shopDay = businessDayStart(new Date(), settings);
  const openedAt = settings.openedAt ? new Date(settings.openedAt) : null;
  return openedAt && openedAt > shopDay ? openedAt : shopDay;
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const listOwnerOrders = asyncHandler(async (req, res) => {
  const filterName = FILTERS[req.query.filter] ? req.query.filter : "all";
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const filter = {};
  if (filterName !== "all") filter.status = { $in: FILTERS[filterName] };
  // Tabs are cleaned every time the shop opens: only this session's
  // orders (scope=all bypasses; older orders remain in History).
  const scope = req.query.scope === "all" ? "all" : "today";
  let start = null;
  if (scope === "today") {
    start = await sessionStart();
    filter.createdAt = { $gte: start };
  }
  if (req.query.q) {
    const rx = new RegExp(escapeRegex(String(req.query.q).slice(0, 60)), "i");
    filter.$or = [{ orderNumber: rx }, { whatsappNumber: rx }];
  }
  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1 })
      .skip(offset)
      .limit(limit)
      .populate("customer", "firstName lastName email whatsappNumber")
      .lean(),
    Order.countDocuments(filter),
  ]);
  res.json({
    success: true,
    orders,
    scope,
    sessionStart: start,
    pagination: { limit, offset, total, hasMore: offset + orders.length < total },
  });
});

export const getOwnerOrder = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id)
    .populate("customer", "firstName lastName email whatsappNumber")
    .lean();
  if (!order) throw new ApiError(404, "Order not found");
  res.json({ success: true, order });
});

// Valid owner transitions. No skipping, no going backwards, reject only
// before preparing. Customer cancel (pending only) is separate.
const TRANSITIONS = {
  pending: ["accepted", "rejected"],
  accepted: ["preparing", "rejected"],
  preparing: ["out_for_delivery"],
  out_for_delivery: ["delivered"],
  delivered: [],
  cancelled: [],
  rejected: [],
};

export const updateOrderStatus = asyncHandler(async (req, res) => {
  const { status, reason } = req.body;
  const existing = await Order.findById(req.params.id).lean();
  if (!existing) throw new ApiError(404, "Order not found");
  if (!TRANSITIONS[existing.status]?.includes(status)) {
    throw new ApiError(
      400,
      `Cannot move an order from ${existing.status} to ${status}`
    );
  }
  const set = { status };
  if (status === "rejected") set.rejectionReason = reason || "";
  if (status === "delivered") {
    // Revenue counts on delivery: cash is collected at the door (COD).
    set.paymentStatus = "paid";
    set.collectedAt = new Date();
  }
  // Atomic on the expected current status, so double-taps/races fail clean.
  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, status: existing.status },
    {
      $set: set,
      $push: { statusHistory: { status, at: new Date(), actor: "owner" } },
    },
    { returnDocument: "after" }
  );
  if (!order) throw new ApiError(409, "Order status changed — refresh and retry");
  res.json({ success: true, order });
});

export const markCashCollected = asyncHandler(async (req, res) => {
  const existing = await Order.findById(req.params.id).lean();
  if (!existing) throw new ApiError(404, "Order not found");
  if (existing.status !== "delivered") {
    throw new ApiError(400, "Cash is collected on delivery — deliver the order first");
  }
  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, status: "delivered" },
    {
      $set: {
        paymentStatus: "paid",
        collectedAt: existing.collectedAt || new Date(),
      },
    },
    { returnDocument: "after" }
  );
  res.json({ success: true, order });
});

// ---- Today summary (Asia/Kolkata day) --------------------------------------
function kolkataDayRange(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  // IST midnight = 18:30 UTC the previous day.
  const start = new Date(Date.UTC(get("year"), get("month") - 1, get("day")) - 5.5 * 3600e3);
  return { start, end: new Date(start.getTime() + 24 * 3600e3) };
}

export const ownerSummary = asyncHandler(async (req, res) => {
  const { start, end } = kolkataDayRange();
  const session = await sessionStart();
  const [today, pendingOrders, activeCount, customToday, customCashCollected, customPendingCount] =
    await Promise.all([
      Order.find({ createdAt: { $gte: start, $lt: end } }).lean(),
      // IDs, not just a count: the bell chimes on a *new* pending ID.
      // Count-only missed order #2 when the owner accepted #1 and a
      // new order arrived inside the same poll window (1 -> 1).
      Order.find({ status: "pending", createdAt: { $gte: session } }).select("_id").lean(),
      Order.countDocuments({ status: { $in: IN_PROGRESS }, createdAt: { $gte: session } }),
      CustomOrder.find({ createdAt: { $gte: start, $lt: end } }).lean(),
      // Custom revenue counts only at Cash Collected (not Served), even if
      // the order was created on an earlier day. Legacy "completed" docs
      // count too, via their completedAt.
      CustomOrder.find({
        $or: [
          { status: "cash_collected", cashCollectedAt: { $gte: start, $lt: end } },
          { status: "completed", completedAt: { $gte: start, $lt: end } },
        ],
      }).lean(),
      // Still open = not yet cash collected (Pending or Served).
      CustomOrder.countDocuments({ status: { $in: ["pending", "served"] } }),
    ]);
  const delivered = today.filter((o) => o.status === "delivered");
  res.json({
    success: true,
    summary: {
      ordersToday: today.length + customToday.length,
      customOrdersToday: customToday.length,
      // Revenue counts on delivery / completion (cash collected then).
      revenueToday:
        delivered.reduce((s, o) => s + (o.total || 0), 0) +
        customCashCollected.reduce((s, o) => s + (o.total || 0), 0),
      deliveryFeesToday:
        delivered.reduce((s, o) => s + (o.deliveryFee || 0), 0) +
        customCashCollected.reduce((s, o) => s + (o.deliveryFee || 0), 0),
      completedToday: delivered.length + customCashCollected.length,
      pendingCount: pendingOrders.length,
      pendingOrderIds: pendingOrders.map((o) => String(o._id)),
      // In-progress (accepted/preparing/out for delivery) this session;
      // activeCount kept as alias for older dashboard builds.
      inProgressCount: activeCount,
      newCount: pendingOrders.length + activeCount,
      activeCount,
      customPendingCount,
    },
  });
});

// ---- Custom orders (Pending -> Served -> Cash Collected) ------------------
// Legacy docs used status "completed"; read them as cash_collected.
const normalizeCustomOrder = (o) =>
  o && o.status === "completed"
    ? { ...o, status: "cash_collected", cashCollectedAt: o.cashCollectedAt || o.completedAt || null }
    : o;

export const listCustomOrders = asyncHandler(async (req, res) => {
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 30));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  // Tabs (All/Pending/Served/Cash Collected) show only the current shop
  // SESSION: created at/after openedAt (set when owner toggles Closed ->
  // Open, so reopening shows fresh tabs; previous session is in History).
  // openedAt unset (older DB) or stale falls back to the shop-day start.
  // scope=all bypasses the session filter (internal use).
  const scope = req.query.scope === "all" ? "all" : "today";
  const filter = {};
  let dayStart = null;
  if (scope === "today") {
    dayStart = await sessionStart();
    filter.createdAt = { $gte: dayStart };
  }
  if (["pending", "served"].includes(req.query.status)) filter.status = req.query.status;
  else if (["cash_collected", "completed"].includes(req.query.status)) {
    filter.status = { $in: ["cash_collected", "completed"] };
  }
  const [rawOrders, total] = await Promise.all([
    CustomOrder.find(filter).sort({ createdAt: -1 }).skip(offset).limit(limit).lean(),
    CustomOrder.countDocuments(filter),
  ]);
  const orders = rawOrders.map(normalizeCustomOrder);
  res.json({
    success: true,
    orders,
    scope,
    businessDayStart: dayStart,
    sessionStart: dayStart,
    pagination: { limit, offset, total, hasMore: offset + orders.length < total },
  });
});

// ---- History: every order ever, custom + customer, read-only --------------
const historyEntry = (type, o) => ({
  id: String(o._id),
  type, // "custom" | "customer"
  orderNumber: o.orderNumber,
  items: o.items || [],
  subtotal: o.subtotal ?? null,
  deliveryFee: o.deliveryFee || 0,
  total: o.total,
  status: type === "custom" ? normalizeCustomOrder(o).status : o.status,
  paymentStatus: o.paymentStatus || null,
  customerName:
    type === "customer" && o.customer && typeof o.customer === "object"
      ? `${o.customer.firstName || ""} ${o.customer.lastName || ""}`.trim() || null
      : null,
  whatsappNumber: type === "customer" ? o.whatsappNumber || o.customer?.whatsappNumber || null : null,
  createdAt: o.createdAt,
});

// IST calendar helpers: a YYYY-MM-DD / YYYY-MM in Asia/Kolkata maps to
// a UTC range offset by -5:30.
const istDayRange = (dateStr) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || "");
  if (!m) return null;
  const start = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]) - 5.5 * 3600e3);
  if (Number.isNaN(start.getTime())) return null;
  return { start, end: new Date(start.getTime() + 24 * 3600e3) };
};
const istDateKey = (date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(date));

// Daily income ("Sell") for an IST range — the ONE counting rule,
// shared by the History calendar and the Revenue tab so both always
// agree: customer income counts on delivery/cash collection, custom
// income only at Cash Collected (legacy "completed" included);
// rejected/cancelled/pending/served never count. Totals include
// delivery fees (order.total). Returns a { "YYYY-MM-DD": day } map.
async function dailyIncome(start, end) {
  const [customerOrders, customOrders] = await Promise.all([
    Order.find({ status: "delivered" }).lean(),
    CustomOrder.find({ status: { $in: ["cash_collected", "completed"] } }).lean(),
  ]);
  const days = {};
  const add = (dateValue, order, kind) => {
    if (!dateValue) return;
    const at = new Date(dateValue);
    if (at < start || at >= end) return;
    const key = istDateKey(at);
    const d = (days[key] ||= {
      date: key, income: 0, deliveryFees: 0, orders: 0,
      customOrders: 0, customerOrders: 0, customIncome: 0, customerIncome: 0,
    });
    d.income += order.total || 0;
    d.deliveryFees += order.deliveryFee || 0;
    d.orders += 1;
    if (kind === "custom") { d.customOrders += 1; d.customIncome += order.total || 0; }
    else { d.customerOrders += 1; d.customerIncome += order.total || 0; }
  };
  for (const o of customerOrders) {
    if (o.paymentStatus === "paid" || o.collectedAt) add(o.collectedAt || o.updatedAt || o.createdAt, o, "customer");
  }
  for (const o of customOrders) add(o.cashCollectedAt || o.completedAt, o, "custom");
  return days;
}

// Daily income calendar (History tab).
export const historyCalendar = asyncHandler(async (req, res) => {
  const month = String(req.query.month || istDateKey(new Date()).slice(0, 7));
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m || +m[2] < 1 || +m[2] > 12) throw new ApiError(400, "month must be YYYY-MM");
  const start = new Date(Date.UTC(+m[1], +m[2] - 1, 1) - 5.5 * 3600e3);
  const end = new Date(Date.UTC(+m[1], +m[2], 1) - 5.5 * 3600e3);
  const days = await dailyIncome(start, end);
  const list = Object.values(days).sort((a, b) => a.date.localeCompare(b.date));
  res.json({
    success: true, month, days: list,
    monthIncome: list.reduce((s, d) => s + d.income, 0),
    monthOrders: list.reduce((s, d) => s + d.orders, 0),
  });
});

export const listHistory = asyncHandler(async (req, res) => {
  const type = ["custom", "customer"].includes(req.query.type) ? req.query.type : "all";
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const q = String(req.query.q || "").trim().toLowerCase().slice(0, 60);
  let dateRange = null;
  if (req.query.date) {
    dateRange = istDayRange(String(req.query.date));
    if (!dateRange) throw new ApiError(400, "date must be YYYY-MM-DD");
  }
  const dateFilter = dateRange
    ? { createdAt: { $gte: dateRange.start, $lt: dateRange.end } }
    : {};
  // Merging two collections: fetch offset+limit newest from each (enough
  // for this page), merge, sort, slice. With a search term, scan a wider
  // window and match in JS so customer name search works too.
  const window = q ? 500 : offset + limit;
  const [customerOrders, customOrders, customerTotal, customTotal] = await Promise.all([
    type === "custom"
      ? []
      : Order.find(dateFilter).sort({ createdAt: -1 }).limit(window)
          .populate("customer", "firstName lastName whatsappNumber").lean(),
    type === "customer"
      ? []
      : CustomOrder.find(dateFilter).sort({ createdAt: -1 }).limit(window).lean(),
    type === "custom" ? 0 : Order.countDocuments(dateFilter),
    type === "customer" ? 0 : CustomOrder.countDocuments(dateFilter),
  ]);
  let entries = [
    ...customerOrders.map((o) => historyEntry("customer", o)),
    ...customOrders.map((o) => historyEntry("custom", o)),
  ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  let total = customerTotal + customTotal;
  if (q) {
    entries = entries.filter((e) =>
      [e.orderNumber, e.customerName, e.whatsappNumber]
        .some((v) => v && String(v).toLowerCase().includes(q))
    );
    total = entries.length;
  }
  const page = entries.slice(offset, offset + limit);
  res.json({
    success: true,
    entries: page,
    pagination: { limit, offset, total, hasMore: offset + page.length < total },
  });
});

export const createCustomOrder = asyncHandler(async (req, res) => {
  const { items: lines } = req.body;
  const deliveryFee = Math.round(req.body.deliveryFee || 0);
  if (lines.length > MAX_ORDER_LINES) {
    throw new ApiError(400, `Too many lines (max ${MAX_ORDER_LINES})`);
  }
  // Resolve menu lines server-side (price/name snapshot from the menu,
  // never trusted from the client).
  const menuIds = [...new Set(lines.map((l) => l.menuItem))];
  const menuItems = await MenuItem.find({ _id: { $in: menuIds }, isDeleted: { $ne: true } }).lean();
  const byId = new Map(menuItems.map((m) => [String(m._id), m]));
  const items = lines.map((line) => {
    if (line.qty > MAX_QTY_PER_LINE) {
      throw new ApiError(400, `Quantity per line is capped at ${MAX_QTY_PER_LINE}`);
    }
    const item = byId.get(String(line.menuItem));
    if (!item) throw new ApiError(400, "A menu item in this order no longer exists");
    const variant = (item.variants || []).find((v) => String(v._id) === String(line.variantId));
    if (!variant) throw new ApiError(400, `Variant not found for ${item.name}`);
    return { menuItem: item._id, variantId: variant._id, name: item.name,
      variantLabel: variant.label, price: variant.price, qty: line.qty };
  });
  const totalUnits = items.reduce((s, i) => s + i.qty, 0);
  if (totalUnits > MAX_TOTAL_UNITS) {
    throw new ApiError(400, `Total units capped at ${MAX_TOTAL_UNITS}`);
  }
  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
  if (subtotal > MAX_ORDER_SUBTOTAL) {
    throw new ApiError(400, `Custom order subtotal capped at ₹${MAX_ORDER_SUBTOTAL}`);
  }
  const order = await CustomOrder.create({
    orderNumber: `CUST-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    items, subtotal, deliveryFee,
    total: subtotal + deliveryFee,
    status: "pending",
  });
  res.status(201).json({ success: true, order });
});

// Three states, one step at a time: Pending -> Served -> Cash Collected,
// undo steps back one. No skipping (Pending -> Cash Collected is rejected).
// Cash Collected marks payment paid; stepping back reverses it.
const CUSTOM_FLOW = ["pending", "served", "cash_collected"];
export const updateCustomOrderStatus = asyncHandler(async (req, res) => {
  const status = req.body.status === "completed" ? "cash_collected" : req.body.status;
  const existing = await CustomOrder.findById(req.params.id).lean();
  if (!existing) throw new ApiError(404, "Custom order not found");
  const current = normalizeCustomOrder(existing).status;
  const from = CUSTOM_FLOW.indexOf(current);
  const to = CUSTOM_FLOW.indexOf(status);
  if (to === -1 || Math.abs(to - from) > 1) {
    throw new ApiError(400, "Custom orders move one step at a time: Pending → Served → Cash Collected");
  }
  const now = new Date();
  const set = { status, completedAt: null };
  if (status === "pending") {
    Object.assign(set, { servedAt: null, cashCollectedAt: null, paymentStatus: "pending" });
  } else if (status === "served") {
    Object.assign(set, {
      servedAt: existing.servedAt || now,
      cashCollectedAt: null,
      paymentStatus: "pending",
    });
  } else {
    Object.assign(set, {
      servedAt: existing.servedAt || now,
      cashCollectedAt: now,
      paymentStatus: "paid",
    });
  }
  const order = await CustomOrder.findOneAndUpdate(
    { _id: req.params.id, status: existing.status },
    { $set: set },
    { returnDocument: "after" }
  );
  if (!order) throw new ApiError(409, "Custom order changed — refresh and retry");
  res.json({ success: true, order: normalizeCustomOrder(order.toObject ? order.toObject() : order) });
});


// ---- Expenses: item + rate + optional note, calendar by IST day ----------
// The owner only ever adds today's spending; the business date is set
// here (Asia/Kolkata), never accepted from the client. The calendar
// endpoint feeds daily totals; the list endpoint serves one clicked
// date. No standalone history feed — by design (Amit, 2026-12-26).
const roundMoney = (n) => Math.round(n * 100) / 100;
const nextMonthKey = (month) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m, 1)); // m is 1-based: this is next month
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

export const createExpense = asyncHandler(async (req, res) => {
  const expense = await Expense.create({
    item: req.body.item,
    rate: roundMoney(req.body.rate),
    note: req.body.note || "",
    date: istDateKey(new Date()),
  });
  res.status(201).json({ success: true, expense });
});

// Daily expense totals for one IST month ("YYYY-MM", default current).
export const expenseCalendar = asyncHandler(async (req, res) => {
  const month = String(req.query.month || istDateKey(new Date()).slice(0, 7));
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m || +m[2] < 1 || +m[2] > 12) throw new ApiError(400, "month must be YYYY-MM");
  // Business dates are stored as IST "YYYY-MM-DD" strings, so the month
  // is a simple string range — no timezone maths at query time.
  const expenses = await Expense.find({
    date: { $gte: `${month}-01`, $lt: `${nextMonthKey(month)}-01` },
  }).lean();
  const days = {};
  for (const e of expenses) {
    const d = (days[e.date] ||= { date: e.date, total: 0, count: 0 });
    d.total = roundMoney(d.total + (e.rate || 0));
    d.count += 1;
  }
  const list = Object.values(days).sort((a, b) => a.date.localeCompare(b.date));
  res.json({
    success: true, month, days: list,
    monthTotal: roundMoney(list.reduce((s, d) => s + d.total, 0)),
  });
});

// One date's expenses (the calendar click), newest first.
export const listExpensesForDate = asyncHandler(async (req, res) => {
  const date = String(req.query.date || "");
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const real = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (!m || real.getUTCMonth() !== +m[2] - 1 || real.getUTCDate() !== +m[3]) {
    throw new ApiError(400, "date must be YYYY-MM-DD");
  }
  const expenses = await Expense.find({ date })
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
  res.json({
    success: true, date, expenses,
    total: roundMoney(expenses.reduce((s, e) => s + (e.rate || 0), 0)),
  });
});

// ---- Revenue: Date | Sell | Expenses | Revenue, nothing else ------------
// Sell reuses dailyIncome() above (the History calendar rule), Expenses
// is the day's Expense total, Revenue = Sell - Expenses. One row per
// IST date in [from, to] — zero days included — oldest first, with
// server-computed totals for the range.
const MAX_REVENUE_DAYS = 366;
const parseDateKey = (value) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  // Reject overflow dates like 2020-02-31 (Date.UTC would roll over).
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) {
    return null;
  }
  return d;
};
const dateKeyOf = (d) =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;

export const revenueReport = asyncHandler(async (req, res) => {
  const from = String(req.query.from || "");
  const to = String(req.query.to || "");
  const fromDate = parseDateKey(from);
  const toDate = parseDateKey(to);
  if (!fromDate || !toDate) {
    throw new ApiError(400, "from and to must be YYYY-MM-DD");
  }
  const dayCount = Math.round((toDate - fromDate) / 86400e3) + 1;
  if (dayCount < 1) throw new ApiError(400, "from must be on or before to");
  if (dayCount > MAX_REVENUE_DAYS) {
    throw new ApiError(400, `Range too large (max ${MAX_REVENUE_DAYS} days)`);
  }
  const start = istDayRange(from).start;
  const end = istDayRange(to).end;
  const [incomeByDate, expenses] = await Promise.all([
    dailyIncome(start, end),
    // Expense dates are IST strings: string range, exclusive next day.
    Expense.find({
      date: { $gte: from, $lt: dateKeyOf(new Date(toDate.getTime() + 86400e3)) },
    }).lean(),
  ]);
  const expensesByDate = {};
  for (const e of expenses) {
    expensesByDate[e.date] = roundMoney((expensesByDate[e.date] || 0) + (e.rate || 0));
  }
  const days = [];
  for (let i = 0; i < dayCount; i += 1) {
    const date = dateKeyOf(new Date(fromDate.getTime() + i * 86400e3));
    const sell = roundMoney(incomeByDate[date]?.income || 0);
    const spent = expensesByDate[date] || 0;
    days.push({ date, sell, expenses: spent, revenue: roundMoney(sell - spent) });
  }
  res.json({
    success: true, from, to, days,
    totals: {
      sell: roundMoney(days.reduce((s, d) => s + d.sell, 0)),
      expenses: roundMoney(days.reduce((s, d) => s + d.expenses, 0)),
      revenue: roundMoney(days.reduce((s, d) => s + d.revenue, 0)),
    },
  });
});

// ---- Menu management -------------------------------------------------------
const slugify = (s) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

const normalizeMenuPatch = (body) => {
  const patch = { ...body };
  if (patch.displayOrder !== undefined && patch.sortOrder === undefined) {
    patch.sortOrder = patch.displayOrder;
  }
  delete patch.displayOrder;
  if (patch.name) patch.slug = slugify(patch.name);
  return patch;
};

export const listOwnerMenu = asyncHandler(async (req, res) => {
  const items = await MenuItem.find({ isDeleted: { $ne: true } })
    .sort({ sortOrder: 1 })
    .lean();
  res.json({ success: true, items });
});

export const createMenuItem = asyncHandler(async (req, res) => {
  const data = normalizeMenuPatch(req.body);
  const clash = await MenuItem.findOne({
    $or: [{ name: data.name }, { slug: data.slug }],
  }).lean();
  if (clash && !clash.isDeleted) {
    throw new ApiError(409, "A menu item with this name already exists");
  }
  if (clash) {
    // Delete + re-add is the only price-change path (no Edit), and the
    // soft-deleted doc still holds the unique name/slug. Revive it with
    // the new fields (absent optionals reset to defaults, like a fresh
    // item) instead of 409ing forever. Old orders keep their snapshots.
    const item = await MenuItem.findOneAndUpdate(
      { _id: clash._id, isDeleted: true },
      {
        $set: {
          description: "", image: "", isAvailable: true,
          isVeg: true, isBestseller: false, sortOrder: 0,
          ...data, isDeleted: false,
        },
      },
      { returnDocument: "after", runValidators: true }
    );
    if (item) return res.status(201).json({ success: true, item });
    throw new ApiError(409, "A menu item with this name already exists");
  }
  const item = await MenuItem.create(data);
  res.status(201).json({ success: true, item });
});

export const setMenuAvailability = asyncHandler(async (req, res) => {
  const item = await MenuItem.findOneAndUpdate(
    { _id: req.params.id, isDeleted: { $ne: true } },
    { $set: { isAvailable: req.body.isAvailable } },
    { returnDocument: "after", runValidators: true }
  );
  if (!item) throw new ApiError(404, "Item not found");
  res.json({ success: true, item });
});

// Soft delete: hidden from menu/ordering, old orders keep their snapshot.
export const deleteMenuItem = asyncHandler(async (req, res) => {
  const item = await MenuItem.findOneAndUpdate(
    { _id: req.params.id, isDeleted: { $ne: true } },
    { $set: { isDeleted: true, isAvailable: false } },
    { returnDocument: "after" }
  );
  if (!item) throw new ApiError(404, "Item not found");
  res.json({ success: true, item });
});
