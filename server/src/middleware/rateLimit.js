// src/middleware/rateLimit.js
import { rateLimit, ipKeyGenerator } from "express-rate-limit";

const json429 = { success: false, message: "Too many requests, try again later" };
// We deliberately do not trust X-Forwarded-For unless TRUST_PROXY is set
// (see app.js), so silence express-rate-limit's proxy validations.
const validate = { trustProxy: false, xForwardedForHeader: false };

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  validate,
  message: json429,
});

// Per-email throttle so rotating IPs cannot spam OTPs to one inbox.
export const emailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  validate,
  keyGenerator: (req) =>
    `email:${String(req.body?.email || req.customer?.email || "unknown").toLowerCase()}`,
  message: json429,
});

// Order creation: per-customer and per-IP caps against fake COD spam.
export const orderCustomerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  validate,
  keyGenerator: (req) => `customer:${req.customer?._id?.toString() || ipKeyGenerator(req.ip)}`,
  message: {
    success: false,
    message: "Too many orders in a short time. Please wait a bit or call the shop.",
  },
});

export const orderIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  validate,
  message: {
    success: false,
    message: "Too many orders in a short time. Please wait a bit or call the shop.",
  },
});

// Owner test-notification button: enough to verify a phone, not a spam toy.
export const pushTestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  validate,
  keyGenerator: (req) => `push-test:${req.customer?.email || ipKeyGenerator(req.ip)}`,
  message: json429,
});
