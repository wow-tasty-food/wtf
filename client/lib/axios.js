
import axios from "axios";

// Default: relative /api on the client's own domain. Next.js rewrites
// proxy it to Express (see next.config.ts), keeping the httpOnly login
// cookie first-party. NEXT_PUBLIC_API_URL overrides this with direct
// cross-origin calls — only for setups where that is intentional.
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL
  ? `${process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, "")}/api`
  : "/api";

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
    // CSRF defence: server requires this custom header on mutations.
    "X-Requested-With": "XMLHttpRequest",
  },
});

// Centralized error handling
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const message =
      error.response?.data?.message ||
      error.message ||
      "Something went wrong";

    return Promise.reject({
      status: error.response?.status,
      message,
      errors: error.response?.data?.errors || [],
    });
  }
);

// ---------------- AUTH APIs ----------------

export const authAPI = {
  signup: (data) => api.post("/auth/customer/signup", data),

  login: (data) => api.post("/auth/customer/login", data),

  verifyOTP: (data) => api.post("/auth/customer/verify-otp", data),

  googleLogin: (credential) =>
    api.post("/auth/customer/google", { credential }),

  getMe: () => api.get("/auth/customer/me"),

  updateMe: (data) => api.patch("/auth/customer/me", data),

  logout: () => api.post("/auth/customer/logout"),
};

// ---------------- MENU APIs ----------------

export const menuAPI = {
  getMenu: () => api.get("/menu"),

  getItem: (slug) => api.get(`/menu/${slug}`),
};

// ---------------- PROFILE APIs ----------------

export const profileAPI = {
  // Step 1 sends an email OTP; step 2 confirms the number change.
  updateWhatsapp: (data) => api.patch("/profile/whatsapp", data),
  verifyWhatsapp: (otp) => api.post("/profile/whatsapp/verify", { otp }),

  addAddress: (data) => api.post("/profile/addresses", data),

  updateAddress: (id, data) =>
    api.patch(`/profile/addresses/${id}`, data),

  setDefaultAddress: (id) =>
    api.patch(`/profile/addresses/${id}/default`),

  deleteAddress: (id) =>
    api.delete(`/profile/addresses/${id}`),
};

// ---------------- ORDER APIs ----------------

export const orderAPI = {
  createOrder: (data) => api.post("/orders", data),

  getOrders: () => api.get("/orders"),

  getOrder: (id) => api.get(`/orders/${id}`),

  reorder: (id) => api.post(`/orders/${id}/reorder`),

  cancelOrder: (id) => api.patch(`/orders/${id}/cancel`),
};

// ---------------- OWNER APIs ----------------
// Owner uses the same customer OTP session; the server only honours
// these when the logged-in customer has isOwner === true.

export const ownerAPI = {
  getSummary: () => api.get("/owner/summary"),

  getSettings: () => api.get("/owner/settings"),

  updateSettings: (data) => api.patch("/owner/settings", data),

  // filter: "new" | "completed" | "rejected"
  getOrders: ({ filter = "all", limit, offset } = {}) =>
    api.get("/owner/orders", { params: { filter, limit, offset } }),

  // status transitions are validated server-side; reason is for rejects.
  updateOrderStatus: (id, status, reason) =>
    api.patch(`/owner/orders/${id}/status`, reason ? { status, reason } : { status }),

  markCashCollected: (id) => api.patch(`/owner/orders/${id}/cash-collected`),

  // Custom orders (owner-created): Pending / Served / Cash Collected.
  // scope "today" (default) = current shop session only; older -> History.
  getCustomOrders: ({ status, limit, offset, scope } = {}) =>
    api.get("/owner/custom-orders", { params: { status, limit, offset, scope } }),

  // History: all orders ever, custom + customer. type: all|custom|customer
  // date: "YYYY-MM-DD" (IST) filters to that day.
  getHistory: ({ type = "all", q, limit, offset, date } = {}) =>
    api.get("/owner/history", { params: { type, q: q || undefined, limit, offset, date } }),

  // Daily income calendar. month: "YYYY-MM"
  getHistoryCalendar: (month) =>
    api.get("/owner/history/calendar", { params: { month } }),

  // Expenses: item + rate + optional note. Date is set server-side
  // (today, IST); calendar gives daily totals, list is one clicked date.
  createExpense: (data) => api.post("/owner/expenses", data),

  getExpenseCalendar: (month) =>
    api.get("/owner/expenses/calendar", { params: { month } }),

  getExpenses: (date) => api.get("/owner/expenses", { params: { date } }),

  // Revenue: daily Sell / Expenses / Revenue rows + totals.
  // from/to are IST "YYYY-MM-DD", inclusive.
  getRevenue: (from, to) => api.get("/owner/revenue", { params: { from, to } }),

  // Web Push (owner lock-screen order alerts).
  getPushConfig: () => api.get("/owner/push/config"),
  subscribePush: (data) => api.post("/owner/push/subscribe", data),
  unsubscribePush: (data) => api.post("/owner/push/unsubscribe", data),
  testPush: () => api.post("/owner/push/test"),

  createCustomOrder: (data) => api.post("/owner/custom-orders", data),

  // status: "pending" | "served" | "cash_collected" (undo allowed)
  updateCustomOrderStatus: (id, status) =>
    api.patch(`/owner/custom-orders/${id}/status`, { status }),

  getMenu: () => api.get("/owner/menu"),

  createMenuItem: (data) => api.post("/owner/menu", data),


  deleteMenuItem: (id) => api.delete(`/owner/menu/${id}`),

  setMenuItemAvailability: (id, isAvailable) =>
    api.patch(`/owner/menu/${id}/availability`, { isAvailable }),
};

// ---------------- SHOP CONFIG API ----------------

export const configAPI = {
  // Shop location + delivery rules + COD-only payment, for fee preview.
  getConfig: () => api.get("/config"),
};


export default api;
