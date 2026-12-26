// src/controllers/customerAuth.controller.js
import { OAuth2Client } from "google-auth-library";
import Customer from "../models/Customer.js";
import { issueOtp, consumeOtp } from "../services/otp.service.js";
import {
  signCustomerToken,
  setCustomerCookie,
  clearCustomerCookie,
} from "../services/token.service.js";
import { ApiError } from "../utils/ApiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { isOwnerEmail, serializeCustomer } from "../utils/owner.js";

// Clear UX errors (Amit, 2026-12-26): small-shop customers were
// confused by generic anti-enumeration responses — unregistered
// sign-in silently sent no OTP. Rate limiting still applies.
const OTP_SENT_MESSAGE = "A 6-digit OTP has been sent to your email.";

export const signup = asyncHandler(async (req, res) => {
  const { email, firstName, lastName, whatsappNumber, ageVerified } = req.body;

  const existing = await Customer.findOne({ email });
  if (existing?.emailVerified) {
    throw new ApiError(409, "This email is already registered. Please sign in instead.");
  }
  let issued;
  if (!existing?.emailVerified) {
    // Profile is stored as *pending* on the OTP record and applied only
    // after OTP proof. The first pending profile wins until it expires,
    // so a second signup cannot overwrite it (pre-hijack).
    issued = await issueOtp(email, "signup", {
      pendingProfile: { firstName, lastName, whatsappNumber, ageVerified },
      preservePending: true,
    });
  }
  res.json({ success: true, message: issued?.cooldown ? "OTP already sent — please wait a minute before requesting another." : OTP_SENT_MESSAGE });
});

export const login = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const customer = await Customer.findOne({ email, emailVerified: true });
  // The owner (OWNER_EMAIL in .env) logs in through this same flow and
  // may not have a customer record yet — still send the OTP.
  if (!customer && !isOwnerEmail(email)) {
    throw new ApiError(404, "No account found with this email. Please sign up first.");
  }
  const issued = await issueOtp(email, "login");
  res.json({ success: true, message: issued?.cooldown ? "OTP already sent — please wait a minute before requesting another." : OTP_SENT_MESSAGE });
});

export const verifyOtp = asyncHandler(async (req, res) => {
  const { email, otp, purpose } = req.body;

  const { pendingProfile } = await consumeOtp(email, purpose, otp);

  let customer = await Customer.findOne({ email });
  if (purpose === "signup") {
    if (customer?.emailVerified) {
      throw new ApiError(400, "Account already verified. Please log in");
    }
    if (!customer) {
      if (!pendingProfile?.firstName) {
        throw new ApiError(400, "Signup session expired. Please sign up again");
      }
      customer = await Customer.create({
        email,
        ...pendingProfile,
        emailVerified: true,
      });
    } else {
      if (pendingProfile?.firstName) Object.assign(customer, pendingProfile);
      customer.emailVerified = true;
      await customer.save();
    }
  } else if (!customer?.emailVerified) {
    if (!isOwnerEmail(email)) throw new ApiError(404, "Account not found");
    // First owner login: create a minimal account so the regular
    // session/profile machinery works. Name/WhatsApp can be completed
    // later like any customer; owner access comes from OWNER_EMAIL.
    customer = customer
      ? Object.assign(customer, { emailVerified: true })
      : await Customer.create({ email, firstName: "Owner", emailVerified: true });
    if (customer.save) await customer.save();
  }

  setCustomerCookie(res, signCustomerToken(customer));
  res.json({ success: true, customer: serializeCustomer(customer) });
});

export const googleAuth = asyncHandler(async (req, res) => {
  // Fail closed when Google sign-in is not configured.
  if (!process.env.GOOGLE_CLIENT_ID) {
    throw new ApiError(503, "Google sign-in is not configured");
  }
  const { credential } = req.body;
  const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    payload = ticket.getPayload();
  } catch {
    throw new ApiError(401, "Invalid Google credential");
  }

  if (!payload?.email || !payload.email_verified) {
    throw new ApiError(401, "Google email not verified");
  }

  const email = payload.email.toLowerCase();
  let customer = await Customer.findOne({ $or: [{ googleId: payload.sub }, { email }] });

  if (!customer) {
    customer = await Customer.create({
      email,
      firstName: payload.given_name || "Customer",
      lastName: payload.family_name || "",
      googleId: payload.sub,
      emailVerified: true,
      authProvider: "google",
    });
  } else if (!customer.googleId) {
    customer.googleId = payload.sub;
    customer.emailVerified = true;
    await customer.save();
  }

  setCustomerCookie(res, signCustomerToken(customer));
  res.json({ success: true, customer: serializeCustomer(customer) });
});

export const getMe = (req, res) => {
  res.json({ success: true, customer: serializeCustomer(req.customer) });
};

export const updateMe = asyncHandler(async (req, res) => {
  const { whatsappNumber, ...rest } = req.body;
  // Setting the FIRST WhatsApp number (e.g. completing a Google profile)
  // is allowed here; changing an existing number must go through the
  // OTP-verified /profile/whatsapp flow.
  if (
    whatsappNumber &&
    req.customer.whatsappNumber &&
    whatsappNumber !== req.customer.whatsappNumber
  ) {
    throw new ApiError(
      400,
      "To change your WhatsApp number, use the verified change flow in your profile"
    );
  }
  Object.assign(req.customer, rest);
  if (whatsappNumber) req.customer.whatsappNumber = whatsappNumber;
  await req.customer.save();
  res.json({ success: true, customer: serializeCustomer(req.customer) });
});

export const logout = asyncHandler(async (req, res) => {
  // Revoke all tokens issued so far, not just clear the cookie.
  req.customer.tokenVersion = (req.customer.tokenVersion || 0) + 1;
  await req.customer.save();
  clearCustomerCookie(res);
  res.json({ success: true, message: "Logged out" });
});
