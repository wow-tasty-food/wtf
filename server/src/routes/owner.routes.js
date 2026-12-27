import { Router } from "express";
import { requireOwner } from "../middleware/requireOwner.js";
import { validate } from "../middleware/validate.js";
import {
  getSettings, patchSettings, listOwnerOrders, getOwnerOrder,
  updateOrderStatus, markCashCollected, ownerSummary, listOwnerMenu,
  createMenuItem, setMenuAvailability, deleteMenuItem,
  listCustomOrders, createCustomOrder, updateCustomOrderStatus, listHistory, historyCalendar,
  createExpense, expenseCalendar, listExpensesForDate, revenueReport,
} from "../controllers/owner.controller.js";
import { pushTestLimiter } from "../middleware/rateLimit.js";
import {
  getPushConfigEndpoint, subscribePush, unsubscribePush, testPush,
} from "../controllers/push.controller.js";
import {
  settingsSchema, orderStatusSchema, menuCreateSchema,
  availabilitySchema, customOrderCreateSchema, customOrderStatusSchema,
  expenseCreateSchema, pushSubscribeSchema, pushUnsubscribeSchema,
} from "../validators/owner.validator.js";

// All owner APIs: logged in via regular OTP + email == OWNER_EMAIL.
const router = Router();
router.use(requireOwner);

router.get("/summary", ownerSummary);
router.get("/settings", getSettings);
router.patch("/settings", validate(settingsSchema), patchSettings);

router.get("/orders", listOwnerOrders);
router.get("/orders/:id", getOwnerOrder);
router.patch("/orders/:id/status", validate(orderStatusSchema), updateOrderStatus);
router.patch("/orders/:id/cash-collected", markCashCollected);

router.get("/custom-orders", listCustomOrders);
router.get("/history", listHistory);
router.get("/history/calendar", historyCalendar);
router.post("/custom-orders", validate(customOrderCreateSchema), createCustomOrder);
router.patch("/custom-orders/:id/status", validate(customOrderStatusSchema), updateCustomOrderStatus);

// Expenses: add today's spending, calendar daily totals, one date's list.
router.post("/expenses", validate(expenseCreateSchema), createExpense);
router.get("/expenses/calendar", expenseCalendar);
router.get("/expenses", listExpensesForDate);

// Web Push: owner device subscriptions for lock-screen order alerts.
router.get("/push/config", getPushConfigEndpoint);
router.post("/push/subscribe", validate(pushSubscribeSchema), subscribePush);
router.post("/push/unsubscribe", validate(pushUnsubscribeSchema), unsubscribePush);
router.post("/push/test", pushTestLimiter, testPush);

// Revenue: daily Sell - Expenses for an IST date range (from/to).
router.get("/revenue", revenueReport);

router.get("/menu", listOwnerMenu);
router.post("/menu", validate(menuCreateSchema), createMenuItem);
router.patch("/menu/:id/availability", validate(availabilitySchema), setMenuAvailability);
router.delete("/menu/:id", deleteMenuItem);

export default router;
