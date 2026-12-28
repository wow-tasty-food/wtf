// Smoke test: boots the real Express app (routes, validators, controllers,
// JWT auth, Mongoose document validation) with the database layer stubbed
// in memory, so it needs no MongoDB or external services. It verifies API
// shapes and business logic, not Mongo persistence/indexes — run the app
// against a real MONGO_URI for that.
process.env.JWT_SECRET = "smoke-test-secret-at-least-32-characters-long";
process.env.CORS_ORIGINS = "http://localhost:3000";
process.env.MAIL_TRANSPORT = "json"; // capture OTP mail in-memory
delete process.env.TRUST_PROXY;
delete process.env.GOOGLE_CLIENT_ID;
// Shop pin for delivery-fee maths (Esplanade, Kolkata placeholder).
process.env.SHOP_LAT = "22.5726";
process.env.SHOP_LNG = "88.3639";
process.env.OWNER_EMAIL = "owner@example.com";

import assert from "node:assert";
import mongoose from "mongoose";

const { default: app } = await import("../src/app.js");
const { default: Customer } = await import("../src/models/Customer.js");
const { default: MenuItem } = await import("../src/models/MenuItem.js");
const { default: Order } = await import("../src/models/Order.js");
const { menuData } = await import("../src/data/menu.data.js");
const { signCustomerToken } = await import("../src/services/token.service.js");
const { isOpenAt, assertOpen } = await import("../src/utils/businessHours.js");
const { calculateBill, deliveryFeeForDistance, discountedPrice, getShopLocation, haversineKm } =
  await import("../src/utils/pricing.js");
const { default: Otp } = await import("../src/models/Otp.js");
const { default: ShopSettings } = await import("../src/models/ShopSettings.js");
const { default: CustomOrder } = await import("../src/models/CustomOrder.js");
const { default: Expense } = await import("../src/models/Expense.js");
const { buildOrderItems } = await import("../src/services/order.service.js");
const { capturedMail } = await import("../src/services/mail.service.js");
const { getJwtSecret } = await import("../src/config/env.js");
const { default: PushSubscription } = await import("../src/models/PushSubscription.js");
const { setPushSenderForTests, notifyOwnerNewOrder, buildNewOrderPayload } =
  await import("../src/services/push.service.js");
const { generateVAPIDKeys } = await import("web-push");

// ---- In-memory stubs -------------------------------------------------------
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
const menuDocs = menuData.map(
  (item, i) => new MenuItem({ ...item, slug: slugify(item.name), sortOrder: i })
);
for (const doc of menuDocs) await doc.validate();

const query = (value) => ({
  sort: (spec = {}) => {
    if (!Array.isArray(value) || !spec.createdAt) return query(value);
    const dir = spec.createdAt < 0 ? -1 : 1;
    return query([...value].sort((a, b) =>
      dir * (new Date(a.createdAt) - new Date(b.createdAt))));
  },
  populate: () => query(value),
  select: () => query(value),
  skip: (n) => query(Array.isArray(value) ? value.slice(n) : value),
  limit: (n) => query(Array.isArray(value) ? value.slice(0, n) : value),
  lean: async () => value,
  then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
});
const matchValue = (actual, cond) => {
  if (cond && typeof cond === "object" && !(cond instanceof Date) && !Array.isArray(cond)) {
    if ("$ne" in cond) return String(actual) !== String(cond.$ne);
    if ("$in" in cond) return cond.$in.map(String).includes(String(actual));
    if ("$gte" in cond || "$lt" in cond) {
      // Date ranges (createdAt) and string ranges (expense IST dates).
      const norm = (v) => (v instanceof Date ? v.getTime() : v);
      const a = norm(actual instanceof Date ? actual : actual);
      const t = actual instanceof Date ? actual.getTime() : a;
      return (!cond.$gte || t >= norm(cond.$gte)) && (!cond.$lt || t < norm(cond.$lt));
    }
  }
  return String(actual) === String(cond);
};
const matches = (doc, filter = {}) =>
  Object.entries(filter).every(([k, cond]) => {
    if (k === "$or") return cond.some((f) => matches(doc, f));
    return matchValue(doc[k], cond);
  });
MenuItem.find = (filter = {}) => query(menuDocs.filter((d) => matches(d, filter)));
MenuItem.findOne = (filter = {}) => {
  const doc = menuDocs.find((d) => matches(d, filter)) || null;
  return query(doc ? doc.toObject() : null);
};
MenuItem.create = async (obj) => {
  const doc = new MenuItem(obj);
  await doc.validate();
  menuDocs.push(doc);
  return doc;
};
MenuItem.findOneAndUpdate = async (filter, update) => {
  const doc = menuDocs.find((d) => matches(d, filter));
  if (!doc) return null;
  Object.assign(doc, update.$set);
  await doc.validate();
  return doc;
};

const customer = new Customer({
  email: "amit@example.com",
  firstName: "Amit",
  lastName: "Kumar",
  whatsappNumber: "+919876543210",
  ageVerified: true,
  emailVerified: true,
});
await customer.validate();
customer.save = async function () {
  await this.validate();
  return this;
};
const customersByEmail = new Map([[customer.email, customer]]);
const customersById = new Map([[customer._id.toString(), customer]]);
const registerCustomer = (c) => {
  c.save = async function () { await this.validate(); return this; };
  customersByEmail.set(c.email, c);
  customersById.set(c._id.toString(), c);
  return c;
};
Customer.findById = async (id) => customersById.get(String(id)) || null;
Customer.findOne = async (filter) => {
  const c = customersByEmail.get(filter.email);
  if (!c) return null;
  if (filter.emailVerified !== undefined && c.emailVerified !== filter.emailVerified) return null;
  return c;
};
Customer.create = async (obj) => {
  const c = new Customer(obj);
  await c.validate();
  return registerCustomer(c);
};

// In-memory OTP store supporting the atomic $inc attempt bump.
const otpStore = new Map();
const otpKey = (email, purpose) => `${email}|${purpose}`;
Otp.findOne = async ({ email, purpose }) => otpStore.get(otpKey(email, purpose)) || null;
Otp.findOneAndUpdate = async (filter, update, options = {}) => {
  if (update.$inc) {
    const doc = [...otpStore.values()].find((d) => String(d._id) === String(filter._id));
    if (!doc || !(doc.attempts < filter.attempts.$lt)) return null;
    doc.attempts += update.$inc.attempts;
    return doc;
  }
  const key = otpKey(filter.email, filter.purpose);
  let doc = otpStore.get(key);
  if (!doc) {
    if (!options.upsert) return null;
    doc = new Otp({ email: filter.email, purpose: filter.purpose, codeHash: "x", expiresAt: new Date() });
    otpStore.set(key, doc);
  }
  Object.assign(doc, update);
  return doc;
};
Otp.deleteOne = async ({ _id }) => {
  for (const [k, d] of otpStore) if (String(d._id) === String(_id)) otpStore.delete(k);
  return { deletedCount: 1 };
};
const lastOtpFor = (email, purpose) =>
  [...capturedMail].reverse().find((m) => m.to === email && m.purpose === purpose)?.code;

let savedOrder = null;
const orders = [];
Order.create = async (obj) => {
  savedOrder = new Order(obj);
  savedOrder.createdAt = savedOrder.createdAt || new Date();
  savedOrder.updatedAt = savedOrder.updatedAt || new Date();
  await savedOrder.validate();
  orders.push(savedOrder);
  return savedOrder;
};
Order.find = (filter = {}) =>
  query(orders.filter((o) => matches(o, filter)).map((o) => o.toObject()));
Order.findOne = (filter = {}) => {
  const doc = orders.find((o) => matches(o, filter));
  return query(doc ? doc.toObject() : null);
};
Order.findById = (id) => {
  const doc = orders.find((o) => String(o._id) === String(id));
  return query(doc ? doc.toObject() : null);
};
Order.findOneAndUpdate = async (filter, update) => {
  const doc = orders.find((o) => matches(o, filter));
  if (!doc) return null;
  if (update.$set) Object.assign(doc, update.$set);
  if (update.$push?.statusHistory) doc.statusHistory.push(update.$push.statusHistory);
  return doc;
};
Order.exists = async (filter = {}) => orders.some((o) => matches(o, filter));
Order.countDocuments = async (filter = {}) =>
  orders.filter((o) => matches(o, filter)).length;

// CustomOrder in-memory stub (same matcher as Order)
const customOrders = [];
CustomOrder.create = async (obj) => {
  const doc = new CustomOrder(obj);
  doc.createdAt = doc.createdAt || new Date();
  doc.updatedAt = doc.updatedAt || new Date();
  await doc.validate();
  customOrders.push(doc);
  return doc;
};
CustomOrder.find = (filter = {}) =>
  query(customOrders.filter((o) => matches(o, filter)).map((o) => o.toObject()));
CustomOrder.findById = (id) => {
  const doc = customOrders.find((o) => String(o._id) === String(id));
  return query(doc ? doc.toObject() : null);
};
CustomOrder.findOneAndUpdate = async (filter, update) => {
  const doc = customOrders.find((o) => matches(o, filter));
  if (!doc) return null;
  if (update.$set) Object.assign(doc, update.$set);
  return doc;
};
CustomOrder.countDocuments = async (filter = {}) =>
  customOrders.filter((o) => matches(o, filter)).length;

// Expense in-memory stub (same matcher as Order)
const expenses = [];
Expense.create = async (obj) => {
  const doc = new Expense(obj);
  doc.createdAt = doc.createdAt || new Date();
  doc.updatedAt = doc.updatedAt || new Date();
  await doc.validate();
  expenses.push(doc);
  return doc;
};
Expense.find = (filter = {}) =>
  query(expenses.filter((e) => matches(e, filter)).map((e) => e.toObject()));

// PushSubscription in-memory stub
const pushSubs = [];
PushSubscription.find = () => query(pushSubs.map((d) => d.toObject()));
PushSubscription.findOneAndUpdate = async (filter, update) => {
  let doc = pushSubs.find((d) => d.endpoint === filter.endpoint);
  if (!doc) {
    doc = new PushSubscription(update.$set);
    pushSubs.push(doc);
  } else {
    Object.assign(doc, update.$set);
  }
  await doc.validate();
  return doc;
};
PushSubscription.deleteOne = async ({ endpoint }) => {
  const i = pushSubs.findIndex((d) => d.endpoint === endpoint);
  if (i >= 0) pushSubs.splice(i, 1);
  return { deletedCount: i >= 0 ? 1 : 0 };
};

// ShopSettings singleton stub
let settingsDoc = null;
ShopSettings.findOne = async () => settingsDoc;
ShopSettings.create = async (obj) => {
  settingsDoc = new ShopSettings(obj);
  await settingsDoc.validate();
  return settingsDoc;
};
ShopSettings.findOneAndUpdate = async (filter, update) => {
  if (!settingsDoc) return null;
  Object.assign(settingsDoc, update.$set);
  await settingsDoc.validate();
  return settingsDoc;
};
// ---------------------------------------------------------------------------

const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
const call = async (method, path, { token, body, headers = {}, raw = false } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(raw ? {} : { "X-Requested-With": "XMLHttpRequest" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json(), headers: res.headers };
};

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
};

try {
  console.log("Business hours + pricing (unit)");
  check("11:00 IST open, 21:59 open, 22:00 closed, 10:59 closed", () => {
    assert.equal(isOpenAt(new Date("2026-12-19T05:30:00Z")), true);
    assert.equal(isOpenAt(new Date("2026-12-19T16:29:00Z")), true);
    assert.equal(isOpenAt(new Date("2026-12-19T16:30:00Z")), false);
    assert.equal(isOpenAt(new Date("2026-12-19T05:29:00Z")), false);
    assert.throws(() => assertOpen(new Date("2026-12-19T20:00:00Z")), /closed/);
  });
  check("delivery fee: free ≤1.5 km, ₹12/km beyond (3 km → ₹36)", () => {
    assert.equal(deliveryFeeForDistance(0), 0);
    assert.equal(deliveryFeeForDistance(1.5), 0);
    assert.equal(deliveryFeeForDistance(3), 36);
    assert.equal(deliveryFeeForDistance(null), null);
    assert.deepEqual(calculateBill(150, 1), {
      distanceKm: 1, deliveryFee: 0, discount: 0, total: 150,
    });
    assert.deepEqual(calculateBill(150, 3), {
      distanceKm: 3, deliveryFee: 36, discount: 0, total: 186,
    });
    // Discount: nearest-rupee unit price; fee never discounted.
    assert.equal(discountedPrice(50, 20), 40);
    assert.equal(discountedPrice(55, 10), 50); // 49.5 rounds up
    assert.equal(discountedPrice(50, 0), 50);
    assert.deepEqual(calculateBill(150, 3, 30), {
      distanceKm: 3, deliveryFee: 36, discount: 30, total: 156,
    });
    // ~1 km north of the shop, and Salt Lake Sector V (~5.69 km → ₹68)
    const shop = getShopLocation();
    assert.ok(Math.abs(haversineKm(shop, { lat: 22.5816, lng: 88.3639 }) - 1) < 0.01);
    assert.equal(
      deliveryFeeForDistance(haversineKm(shop, { lat: 22.5867, lng: 88.4172 })), 68);
  });

  console.log("API smoke (DB stubbed in memory)");
  const health = await call("GET", "/health");
  check("GET /health", () => assert.equal(health.status, 200));

  const config = await call("GET", "/config");
  check("GET /config: shop pin, delivery rules, COD only", () => {
    assert.equal(config.status, 200);
    assert.equal(config.data.shop.lat, 22.5726);
    assert.equal(config.data.delivery.freeRadiusKm, 1.5);
    assert.equal(config.data.delivery.perKmRate, 12);
    assert.deepEqual(config.data.payment.methods, ["cod"]);
  });

  check("security headers present, no X-Powered-By, trust proxy off by default", () => {
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    assert.match(health.headers.get("content-security-policy") || "", /frame-ancestors 'none'/);
    assert.equal(health.headers.get("x-powered-by"), null);
    assert.ok(!app.get("trust proxy"));
  });
  const evilCors = await call("GET", "/menu", { headers: { Origin: "https://evil.example" } });
  check("CORS evil origin gets clean 403", () => assert.equal(evilCors.status, 403));
  check("weak/placeholder JWT_SECRET is rejected", () => {
    const prev = process.env.JWT_SECRET;
    process.env.JWT_SECRET = "change-me-to-a-long-random-string";
    assert.throws(() => getJwtSecret(), /JWT_SECRET/);
    process.env.JWT_SECRET = prev;
  });
  const googleOff = await call("POST", "/auth/customer/google", {
    body: { credential: "not-a-real-credential" },
  });
  check("Google auth fails closed when unconfigured (503)", () =>
    assert.equal(googleOff.status, 503));

  console.log("Auth (signup pending profile, clear errors)");
  const victimSignup = await call("POST", "/auth/customer/signup", {
    body: {
      email: "victim@example.com", firstName: "Victim", lastName: "Real",
      whatsappNumber: "+919111111111", ageVerified: true,
    },
  });
  const attackerSignup = await call("POST", "/auth/customer/signup", {
    body: {
      email: "victim@example.com", firstName: "Attacker", lastName: "Fake",
      whatsappNumber: "+919222222222", ageVerified: true,
    },
  });
  const verifiedSignup = await call("POST", "/auth/customer/signup", {
    body: {
      email: "amit@example.com", firstName: "Amit", lastName: "Kumar",
      whatsappNumber: "+919876543210", ageVerified: true,
    },
  });
  check("signup: new email 200, already-registered email 409 clear error", () => {
    assert.equal(victimSignup.status, 200);
    assert.equal(attackerSignup.status, 200);
    assert.equal(verifiedSignup.status, 409);
    assert.match(verifiedSignup.data.message, /already registered.*sign in/i);
  });
  const victimOtp = lastOtpFor("victim@example.com", "signup");
  check("OTP email: HTML design + plain-text fallback, code not in subject", () => {
    const mail = [...capturedMail].reverse().find(
      (m) => m.to === "victim@example.com" && m.purpose === "signup"
    );
    const parsed = JSON.parse(mail.message);
    assert.equal(parsed.subject, "Your WTF verification code");
    assert.ok(!parsed.subject.includes(victimOtp));
    assert.match(parsed.html, /Wow Tasty Food/);
    assert.match(parsed.html, /expires in/);
    assert.ok(parsed.html.includes(victimOtp));
    assert.ok(!/<script/i.test(parsed.html));
    assert.ok(parsed.text.includes(victimOtp));
    assert.match(parsed.text, /expires in 10 minutes/);
  });
  const victimVerify = await call("POST", "/auth/customer/verify-otp", {
    body: { email: "victim@example.com", otp: victimOtp, purpose: "signup" },
  });
  check("signup profile applied only after OTP; attacker overwrite blocked", () => {
    assert.equal(victimVerify.status, 200, JSON.stringify(victimVerify.data));
    assert.equal(victimVerify.data.customer.firstName, "Victim");
    assert.equal(victimVerify.data.customer.whatsappNumber, "+919111111111");
    assert.equal(victimVerify.data.customer.tokenVersion, undefined);
  });
  const loginUnknown = await call("POST", "/auth/customer/login", {
    body: { email: "nobody@example.com" },
  });
  const loginKnown = await call("POST", "/auth/customer/login", {
    body: { email: "amit@example.com" },
  });
  const loginKnownAgain = await call("POST", "/auth/customer/login", {
    body: { email: "amit@example.com" },
  });
  check("login: unknown email 404 clear error, known email 200, cooldown message", () => {
    assert.equal(loginUnknown.status, 404);
    assert.match(loginUnknown.data.message, /No account found.*sign up first/i);
    assert.equal(loginKnown.status, 200);
    assert.equal(loginKnownAgain.status, 200);
    assert.match(loginKnownAgain.data.message, /already sent|wait/i);
  });

  const menu = await call("GET", "/menu");
  const items = menu.data.categories.flatMap((c) => c.items);
  check("GET /menu: 6 categories, 19 items, veg/bestseller tags", () => {
    assert.equal(menu.data.categories.length, 6);
    assert.equal(items.length, 19);
    assert.ok(items.every((i) => typeof i.isVeg === "boolean"));
    assert.ok(items.some((i) => i.isBestseller));
    assert.equal(items.find((i) => i.name === "Steam Momo").variants[0].price, 50);
  });

  const token = signCustomerToken(customer);
  const me = await call("GET", "/auth/customer/me", { token });
  check("GET /auth/customer/me with JWT", () => {
    assert.equal(me.status, 200);
    assert.equal(me.data.customer.profileComplete, true);
  });

  const addr = await call("POST", "/profile/addresses", {
    token,
    body: {
      label: "Hostel",
      house: "Room 12",
      line1: "College Street",
      area: "College Street",
      landmark: "Near College More",
      pincode: "700073",
      lat: 22.5816, // ~1 km from the shop -> free delivery
      lng: 88.3639,
    },
  });
  check("POST /profile/addresses stores map fields, becomes default", () => {
    assert.equal(addr.status, 201, JSON.stringify(addr.data));
    const a = addr.data.addresses[0];
    assert.equal(a.lat, 22.5816);
    assert.equal(a.pincode, "700073");
    assert.equal(a.house, "Room 12");
    assert.equal(a.isDefault, true);
  });
  const addressId = addr.data.addresses[0]._id;

  const farAddr = await call("POST", "/profile/addresses", {
    token,
    body: {
      label: "Office",
      line1: "Salt Lake, Sector V",
      area: "Salt Lake",
      pincode: "700091",
      lat: 22.5867, // ~5.69 km from the shop -> ₹91 delivery
      lng: 88.4172,
    },
  });
  const farAddressId = farAddr.data.addresses.find((a) => a.area === "Salt Lake")._id;

  const noPinAddr = await call("POST", "/profile/addresses", {
    token,
    body: { label: "Home", line1: "No pin street, Kolkata", area: "Kolkata" },
  });
  const noPinAddressId = noPinAddr.data.addresses.find(
    (a) => a.line1 === "No pin street, Kolkata"
  )._id;

  let spareAddressId = null;
  for (const label of ["Other", "Home"]) {
    const r = await call("POST", "/profile/addresses", {
      token,
      body: { label, line1: "Some street, Kolkata", area: "Kolkata" },
    });
    spareAddressId = r.data.addresses[r.data.addresses.length - 1]._id;
  }
  const sixth = await call("POST", "/profile/addresses", {
    token,
    body: { label: "Home", line1: "One address too many" },
  });
  check("6th address rejected (limit 5)", () => assert.equal(sixth.status, 400));

  const steamMomo = items.find((i) => i.name === "Steam Momo");
  const coldCoffee = items.find((i) => i.name === "Cold Coffee");
  const orderBody = {
    items: [
      { itemId: steamMomo._id, variantId: steamMomo.variants[0]._id, qty: 2 },
      { itemId: coldCoffee._id, variantId: coldCoffee.variants[0]._id, qty: 1 },
    ],
    addressId,
    paymentMethod: "cod",
    note: "Extra chutney",
  };

  // Order creation is capped at 10/hour per customer, and this script
  // places more orders than that in open hours. Later slices use a
  // fresh fake customer each so they don't trip the limiter (the
  // rate-limit check at the end still exercises it on the main one).
  const freshOrderCustomer = async (email) => {
    const c = new Customer({
      email, firstName: "Smoke", lastName: "Tester",
      whatsappNumber: "+919111111111", ageVerified: true, emailVerified: true,
    });
    await c.validate();
    registerCustomer(c);
    const freshToken = signCustomerToken(c);
    const addr = await call("POST", "/profile/addresses", {
      token: freshToken,
      body: {
        label: "Home", line1: "College Street", area: "College Street",
        pincode: "700073", lat: 22.5816, lng: 88.3639,
      },
    });
    assert.equal(addr.status, 201, `address for ${email}: ${JSON.stringify(addr.data)}`);
    return { token: freshToken, body: { ...orderBody, addressId: addr.data.addresses[0]._id } };
  };

  console.log("Order abuse caps + CSRF");
  const csrf = await call("POST", "/orders", { token, body: orderBody, raw: true });
  check("mutation without X-Requested-With is 403 (CSRF)", () =>
    assert.equal(csrf.status, 403));
  const dupLines = await call("POST", "/orders", {
    token,
    body: {
      addressId,
      items: [
        { itemId: steamMomo._id, variantId: steamMomo.variants[0]._id, qty: 15 },
        { itemId: steamMomo._id, variantId: steamMomo.variants[0]._id, qty: 15 },
      ],
    },
  });
  check("duplicate lines merged then qty-capped (30 > 20 rejected)", () =>
    assert.equal(dupLines.status, 400));
  const tooManyUnits = await call("POST", "/orders", {
    token,
    body: {
      addressId,
      items: [
        { itemId: steamMomo._id, variantId: steamMomo.variants[0]._id, qty: 20 },
        { itemId: coldCoffee._id, variantId: coldCoffee.variants[0]._id, qty: 20 },
        { itemId: items.find((i) => i.name === "Egg Roll")._id,
          variantId: items.find((i) => i.name === "Egg Roll").variants[0]._id, qty: 11 },
      ],
    },
  });
  check("total units cap (51 > 50 rejected)", () => assert.equal(tooManyUnits.status, 400));
  const fried = items.find((i) => i.name === "Fried Chicken (5 pcs)");
  const tooValuable = await call("POST", "/orders", {
    token,
    body: {
      addressId,
      items: [
        { itemId: fried._id, variantId: fried.variants[0]._id, qty: 20 },
        { itemId: steamMomo._id, variantId: steamMomo.variants[0]._id, qty: 1 },
      ],
    },
  });
  check("order value cap (₹2,050 > ₹2,000 rejected)", () =>
    assert.equal(tooValuable.status, 400));
  await call("PATCH", `/profile/addresses/${spareAddressId}`, {
    token, body: { lat: 28.6139, lng: 77.209 }, // Delhi pin
  });
  const tooFar = await call("POST", "/orders", {
    token, body: { ...orderBody, addressId: spareAddressId },
  });
  check("delivery radius cap (Delhi pin rejected)", () => {
    assert.equal(tooFar.status, 400);
    assert.match(tooFar.data.message, /within 15 km/);
  });

  if (isOpenAt()) {
    const upi = await call("POST", "/orders", {
      token,
      body: { ...orderBody, paymentMethod: "upi" },
    });
    check("POST /orders with UPI is rejected (COD only)", () =>
      assert.equal(upi.status, 400));

    const noPin = await call("POST", "/orders", {
      token,
      body: { ...orderBody, addressId: noPinAddressId },
    });
    check("POST /orders without a map pin is rejected with guidance", () => {
      assert.equal(noPin.status, 400);
      assert.match(noPin.data.message, /map pin/);
    });

    const created = await call("POST", "/orders", { token, body: orderBody });
    check("POST /orders ~1 km away: subtotal 150, FREE delivery, COD pay_later", () => {
      assert.equal(created.status, 201, JSON.stringify(created.data));
      const o = created.data.order;
      assert.equal(o.subtotal, 150);
      assert.equal(o.deliveryFee, 0);
      assert.ok(Math.abs(o.distanceKm - 1) < 0.01, `distanceKm=${o.distanceKm}`);
      assert.equal(o.discount, 0);
      assert.equal(o.total, 150);
      assert.equal(o.paymentMethod, "cod");
      assert.equal(o.paymentStatus, "pay_later");
      assert.equal(o.address.area, "College Street");
      assert.equal(o.address.lat, 22.5816);
      assert.equal(o.status, "pending");
    });
    const orderId = created.data.order._id;

    const list = await call("GET", "/orders", { token });
    check("GET /orders lists it as ongoing", () => assert.equal(list.data.ongoing.length, 1));

    const removedRoute = await call("POST", `/orders/${orderId}/` + "re" + "order", { token });
    check("removed repeat-order route returns 404", () =>
      assert.equal(removedRoute.status, 404));

    const cancelled = await call("PATCH", `/orders/${orderId}/cancel`, { token });
    check("PATCH cancel while pending works", () =>
      assert.equal(cancelled.data.order.status, "cancelled"));
    const cancelAgain = await call("PATCH", `/orders/${orderId}/cancel`, { token });
    check("cancelling again is rejected", () => assert.equal(cancelAgain.status, 400));

    const far = await call("POST", "/orders", {
      token,
      body: { ...orderBody, addressId: farAddressId },
    });
    check("Salt Lake order ~5.69 km: delivery ₹68 (₹12/km), total 218", () => {
      assert.equal(far.status, 201, JSON.stringify(far.data));
      assert.ok(Math.abs(far.data.order.distanceKm - 5.69) < 0.01);
      assert.equal(far.data.order.deliveryFee, 68);
      assert.equal(far.data.order.total, 218);
      assert.equal(far.data.order.paymentMethod, "cod");
      assert.equal(far.data.order.paymentStatus, "pay_later");
    });
  } else {
    const created = await call("POST", "/orders", { token, body: orderBody });
    check("POST /orders blocked outside business hours", () => {
      assert.equal(created.status, 400);
      assert.match(created.data.message, /closed/);
    });
    console.log("  (outside 11–22 IST: order-flow checks replaced by the closed check)");
  }


  console.log("Owner backend (same OTP login, OWNER_EMAIL gate)");
  check("regular customer is not owner", () => assert.equal(me.data.customer.isOwner, false));
  const custOwnerTry = await call("GET", "/owner/summary", { token });
  const anonOwnerTry = await call("GET", "/owner/summary");
  check("customer token 403 / no token 401 on owner APIs", () => {
    assert.equal(custOwnerTry.status, 403);
    assert.equal(anonOwnerTry.status, 401);
  });
  await call("POST", "/auth/customer/login", { body: { email: "owner@example.com" } });
  await new Promise((r) => setTimeout(r, 50));
  const ownerOtp = lastOtpFor("owner@example.com", "login");
  const wrongOtp = ownerOtp === "000000" ? "000001" : "000000";
  const ownerWrong = await call("POST", "/auth/customer/verify-otp", {
    body: { email: "owner@example.com", otp: wrongOtp, purpose: "login" },
  });
  const ownerVerify = await call("POST", "/auth/customer/verify-otp", {
    body: { email: "owner@example.com", otp: ownerOtp, purpose: "login" },
  });
  check("owner logs in via regular OTP (no prior customer record), isOwner=true", () => {
    assert.ok(ownerOtp, "owner OTP mail captured");
    assert.equal(ownerWrong.status, 400);
    assert.equal(ownerVerify.status, 200, JSON.stringify(ownerVerify.data));
    assert.equal(ownerVerify.data.customer.isOwner, true);
  });
  const ownerCustomer = customersByEmail.get("owner@example.com");
  const ownerToken = signCustomerToken(ownerCustomer);
  const ownerMe = await call("GET", "/auth/customer/me", { token: ownerToken });
  check("GET /me reports isOwner for owner session", () =>
    assert.equal(ownerMe.data.customer.isOwner, true));
  delete process.env.OWNER_EMAIL;
  const ownerDisabled = await call("GET", "/owner/summary", { token: ownerToken });
  process.env.OWNER_EMAIL = "owner@example.com";
  check("OWNER_EMAIL unset disables owner access (fail closed)", () =>
    assert.equal(ownerDisabled.status, 403));

  const settings0 = await call("GET", "/owner/settings", { token: ownerToken });
  check("owner settings seeded from env placeholder", () => {
    assert.equal(settings0.status, 200, JSON.stringify(settings0.data));
    assert.equal(settings0.data.settings.lat, 22.5726);
    assert.equal(settings0.data.settings.isOpen, true);
    assert.equal(settings0.data.settings.openHour, 11);
  });
  const settingsPatch = await call("PATCH", "/owner/settings", {
    token: ownerToken, body: { address: "Salt Lake, Kolkata", lat: 22.5867, lng: 88.4172 },
  });
  const configAfter = await call("GET", "/config");
  check("settings PATCH changes public config pin (delivery measured from there)", () => {
    assert.equal(settingsPatch.status, 200, JSON.stringify(settingsPatch.data));
    assert.equal(configAfter.data.shop.lat, 22.5867);
    assert.equal(configAfter.data.shop.address, "Salt Lake, Kolkata");
    assert.equal(
      deliveryFeeForDistance(haversineKm(configAfter.data.shop, { lat: 22.5867, lng: 88.4172 })), 0);
  });
  await call("PATCH", "/owner/settings", {
    token: ownerToken, body: { address: "Esplanade, Kolkata (placeholder)", lat: 22.5726, lng: 88.3639 },
  });

  // Shop-wide discount: owner sets %, purpose; server prices orders.
  console.log("Discount (settings, config, order math, tamper, snapshot)");
  const badPct = await call("PATCH", "/owner/settings", {
    token: ownerToken, body: { discountPercent: 95 },
  });
  const fracPct = await call("PATCH", "/owner/settings", {
    token: ownerToken, body: { discountPercent: 10.5 },
  });
  const longPurpose = await call("PATCH", "/owner/settings", {
    token: ownerToken, body: { discountPurpose: "x".repeat(61) },
  });
  const extraField = await call("PATCH", "/owner/settings", {
    token: ownerToken, body: { discountPercent: 20, hacker: true },
  });
  const custDiscount = await call("PATCH", "/owner/settings", {
    token, body: { discountPercent: 50 },
  });
  check("discount validation: >90, fractional, long purpose, extra field, non-owner rejected", () => {
    assert.equal(badPct.status, 400);
    assert.equal(fracPct.status, 400);
    assert.equal(longPurpose.status, 400);
    assert.equal(extraField.status, 400);
    assert.equal(custDiscount.status, 403);
  });
  // Purpose is required while discount is on (marquee shows it).
  const noPurpose = await call("PATCH", "/owner/settings", {
    token: ownerToken, body: { discountPercent: 20 },
  });
  const blankPurpose = await call("PATCH", "/owner/settings", {
    token: ownerToken, body: { discountPercent: 20, discountPurpose: "   " },
  });
  check("discount purpose required: percent>0 with missing/blank purpose rejected", () => {
    assert.equal(noPurpose.status, 400, JSON.stringify(noPurpose.data));
    assert.equal(blankPurpose.status, 400, JSON.stringify(blankPurpose.data));
  });
  // Widen hours for this block so order checks run at any time of day.
  const discountPatch = await call("PATCH", "/owner/settings", {
    token: ownerToken,
    body: { discountPercent: 20, discountPurpose: "  Eid special  ", openHour: 0, closeHour: 24 },
  });
  const configDiscount = await call("GET", "/config");
  check("public config exposes discount percent + trimmed purpose", () => {
    assert.equal(discountPatch.status, 200, JSON.stringify(discountPatch.data));
    assert.equal(discountPatch.data.settings.discountPercent, 20);
    assert.deepEqual(configDiscount.data.discount, { percent: 20, purpose: "Eid special" });
  });
  const clearPurposeWhileOn = await call("PATCH", "/owner/settings", {
    token: ownerToken, body: { discountPurpose: "" },
  });
  check("clearing purpose while discount live rejected", () => {
    assert.equal(clearPurposeWhileOn.status, 400, JSON.stringify(clearPurposeWhileOn.data));
  });
  // Client tries to tamper price/discount/total — all must be ignored.
  // Steam Momo ₹50 x2 -> ₹40 each, Cold Coffee ₹50 -> ₹40: 150-30=120.
  const discountCustomer = await freshOrderCustomer("discount@example.com");
  const discountOrder = await call("POST", "/orders", {
    token: discountCustomer.token,
    body: {
      ...discountCustomer.body, discount: 999, discountPercent: 90, total: 1, subtotal: 1,
      items: orderBody.items.map((i) => ({ ...i, price: 1 })),
    },
  });
  check("discount order: server math 150-30=120, client tamper ignored, snapshot stored", () => {
    assert.equal(discountOrder.status, 201, JSON.stringify(discountOrder.data));
    const o = discountOrder.data.order;
    assert.equal(o.subtotal, 150);
    assert.equal(o.originalSubtotal, 150);
    assert.equal(o.discount, 30);
    assert.equal(o.discountPercent, 20);
    assert.equal(o.discountPurpose, "Eid special");
    assert.equal(o.deliveryFee, 0);
    assert.equal(o.total, 120);
    assert.ok(o.items.every((i) => i.price === 50), "item prices from DB menu");
  });
  assert.equal(discountOrder.status, 201,
    `discount order rejected: ${JSON.stringify(discountOrder.data)}`);
  const discountOrderId = discountOrder.data.order._id;
  await call("PATCH", "/owner/settings", {
    token: ownerToken, body: { discountPercent: 0, discountPurpose: "" },
  });
  const configOff = await call("GET", "/config");
  const snapshotOrder = await call("GET", `/orders/${discountOrderId}`,
    { token: discountCustomer.token });
  const normalOrder = await call("POST", "/orders",
    { token: discountCustomer.token, body: discountCustomer.body });
  check("0% = normal pricing; earlier order snapshot unchanged after setting change", () => {
    assert.deepEqual(configOff.data.discount, { percent: 0, purpose: "" });
    assert.equal(snapshotOrder.data.order.discount, 30);
    assert.equal(snapshotOrder.data.order.discountPercent, 20);
    assert.equal(snapshotOrder.data.order.total, 120);
    assert.equal(normalOrder.status, 201, JSON.stringify(normalOrder.data));
    assert.equal(normalOrder.data.order.discount, 0);
    assert.equal(normalOrder.data.order.discountPercent, 0);
    assert.equal(normalOrder.data.order.total, 150);
  });
  // Clean up so later checks see the usual shop: cancel both, restore hours.
  assert.equal(normalOrder.status, 201,
    `normal order rejected: ${JSON.stringify(normalOrder.data)}`);
  await call("PATCH", `/orders/${discountOrderId}/cancel`,
    { token: discountCustomer.token });
  await call("PATCH", `/orders/${normalOrder.data.order._id}/cancel`,
    { token: discountCustomer.token });
  await call("PATCH", "/owner/settings", {
    token: ownerToken, body: { openHour: 11, closeHour: 22 },
  });

  // Menu management
  const newItem = await call("POST", "/owner/menu", {
    token: ownerToken,
    body: {
      name: "Test Special Roll", category: "Rolls", description: "Smoke item",
      variants: [{ label: "Regular", price: 80 }], isVeg: false, sortOrder: 99,
    },
  });
  const newItemId = newItem.data.item?._id;
  const dupItem = await call("POST", "/owner/menu", {
    token: ownerToken,
    body: { name: "Test Special Roll", category: "Rolls", variants: [{ label: "Regular", price: 80 }] },
  });
  check("owner creates menu item; duplicate name 409", () => {
    assert.equal(newItem.status, 201, JSON.stringify(newItem.data));
    assert.equal(newItem.data.item.slug, "test-special-roll");
    assert.equal(dupItem.status, 409);
  });
  const menuAfterCreate = await call("GET", "/menu");
  check("public menu reflects new item", () =>
    assert.ok(menuAfterCreate.data.categories.flatMap((c) => c.items)
      .some((i) => i.name === "Test Special Roll")));
  await call("PATCH", `/owner/menu/${newItemId}/availability`, {
    token: ownerToken, body: { isAvailable: false },
  });
  let unavailableBlocked = false;
  try {
    await buildOrderItems([{ itemId: String(newItemId),
      variantId: String(newItem.data.item.variants[0]._id), qty: 1 }]);
  } catch { unavailableBlocked = true; }
  check("unavailable item is not orderable", () => assert.equal(unavailableBlocked, true));
  const editAttempt = await call("PATCH", `/owner/menu/${newItemId}`, {
    token: ownerToken, body: { displayOrder: 5, isAvailable: true },
  });
  check("menu item edit endpoint removed (404)", () =>
    assert.equal(editAttempt.status, 404, JSON.stringify(editAttempt.data)));
  await call("DELETE", `/owner/menu/${newItemId}`, { token: ownerToken });
  const menuAfterDelete = await call("GET", "/menu");
  const ownerMenuAfter = await call("GET", "/owner/menu", { token: ownerToken });
  check("soft-deleted item hidden from public + owner menu", () => {
    assert.ok(!menuAfterDelete.data.categories.flatMap((c) => c.items)
      .some((i) => i.name === "Test Special Roll"));
    assert.ok(!ownerMenuAfter.data.items.some((i) => i.name === "Test Special Roll"));
  });
  // No Edit exists, so delete + re-add is the price-change path: re-adding
  // the same name (new price) must work, not 409 against the deleted doc.
  const reAdded = await call("POST", "/owner/menu", {
    token: ownerToken,
    body: {
      name: "Test Special Roll", category: "Rolls",
      variants: [{ label: "Regular", price: 90 }], isVeg: false,
    },
  });
  const menuAfterReAdd = await call("GET", "/menu");
  check("deleted item re-added with same name + new price", () => {
    assert.equal(reAdded.status, 201, JSON.stringify(reAdded.data));
    const item = menuAfterReAdd.data.categories.flatMap((c) => c.items)
      .find((i) => i.name === "Test Special Roll");
    assert.ok(item, "re-added item on public menu");
    assert.equal(item.variants[0].price, 90);
  });
  await call("DELETE", `/owner/menu/${reAdded.data.item?._id}`, { token: ownerToken });

  if (isOpenAt()) {
    // Second pending order to reject; far order (₹218) to deliver.
    const deskCustomer = await freshOrderCustomer("orderdesk@example.com");
    const second = await call("POST", "/orders",
      { token: deskCustomer.token, body: deskCustomer.body });
    assert.equal(second.status, 201,
      `order-desk order rejected: ${JSON.stringify(second.data)}`);
    const secondId = second.data.order._id;
    const farOrder = orders.find((o) => o.total === 218 && o.status === "pending");
    const newList = await call("GET", "/owner/orders?filter=new", { token: ownerToken });
    check("GET /owner/orders?filter=new contains pending orders", () => {
      assert.equal(newList.status, 200, JSON.stringify(newList.data));
      assert.ok(newList.data.orders.some((o) => String(o._id) === String(secondId)));
      assert.ok(newList.data.orders.every((o) => ["pending","accepted","preparing","out_for_delivery"].includes(o.status)));
    });
    const skip = await call("PATCH", `/owner/orders/${farOrder._id}/status`, {
      token: ownerToken, body: { status: "delivered" },
    });
    check("invalid transition pending->delivered rejected", () =>
      assert.equal(skip.status, 400));
    const rejected = await call("PATCH", `/owner/orders/${secondId}/status`, {
      token: ownerToken, body: { status: "rejected", reason: "Out of stock" },
    });
    check("owner rejects pending order with reason, actor=owner in history", () => {
      assert.equal(rejected.status, 200, JSON.stringify(rejected.data));
      assert.equal(rejected.data.order.status, "rejected");
      assert.equal(rejected.data.order.rejectionReason, "Out of stock");
      assert.equal(rejected.data.order.statusHistory.at(-1).actor, "owner");
    });
    for (const status of ["accepted", "preparing", "out_for_delivery", "delivered"]) {
      const r = await call("PATCH", `/owner/orders/${farOrder._id}/status`, {
        token: ownerToken, body: { status },
      });
      assert.equal(r.status, 200, `${status}: ${JSON.stringify(r.data)}`);
      if (status === "accepted") {
        // No Active tab: accepted order stays in New (active = alias).
        const stillNew = await call("GET", "/owner/orders?filter=new", { token: ownerToken });
        const alias = await call("GET", "/owner/orders?filter=active", { token: ownerToken });
        check("accepted order stays in New tab (no Active tab; alias works)", () => {
          assert.ok(stillNew.data.orders.some((o) => String(o._id) === String(farOrder._id)
            && o.status === "accepted"));
          assert.ok(alias.data.orders.some((o) => String(o._id) === String(farOrder._id)));
        });
        const cancelAfterAccept = await call("PATCH", `/orders/${farOrder._id}/cancel`, { token });
        check("customer cancel after owner accepts is rejected (400)", () =>
          assert.equal(cancelAfterAccept.status, 400));
      }
      if (status === "delivered") {
        check("delivered marks COD paid + collectedAt (revenue on delivery)", () => {
          assert.equal(r.data.order.paymentStatus, "paid");
          assert.ok(r.data.order.collectedAt);
        });
      }
    }
    const cash = await call("PATCH", `/owner/orders/${farOrder._id}/cash-collected`, {
      token: ownerToken,
    });
    check("cash-collected on delivered order is ok (idempotent)", () => {
      assert.equal(cash.status, 200);
      assert.equal(cash.data.order.paymentStatus, "paid");
    });
    const completedList = await call("GET", "/owner/orders?filter=completed", { token: ownerToken });
    const rejectedList = await call("GET", "/owner/orders?filter=rejected", { token: ownerToken });
    check("delivered in Completed, rejected in Rejected tabs", () => {
      assert.ok(completedList.data.orders.some((o) => String(o._id) === String(farOrder._id)));
      assert.ok(rejectedList.data.orders.some((o) => String(o._id) === String(secondId)));
    });
    const backwards = await call("PATCH", `/owner/orders/${farOrder._id}/status`, {
      token: ownerToken, body: { status: "accepted" },
    });
    check("backwards transition from delivered rejected", () =>
      assert.equal(backwards.status, 400));
    const summary = await call("GET", "/owner/summary", { token: ownerToken });
    check("today summary counts delivered revenue (IST)", () => {
      assert.equal(summary.status, 200, JSON.stringify(summary.data));
      assert.ok(summary.data.summary.ordersToday >= 3);
      assert.equal(summary.data.summary.revenueToday, 218);
      assert.equal(summary.data.summary.deliveryFeesToday, 68);
      assert.equal(summary.data.summary.completedToday, 1);
    });
    // Manual Closed toggle blocks ordering even in hours.
    await call("PATCH", "/owner/settings", { token: ownerToken, body: { isOpen: false } });
    const closedTry = await call("POST", "/orders",
      { token: deskCustomer.token, body: deskCustomer.body });
    await call("PATCH", "/owner/settings", { token: ownerToken, body: { isOpen: true } });
    check("manual Closed toggle blocks ordering with clear error", () => {
      assert.equal(closedTry.status, 400, JSON.stringify(closedTry.data));
      assert.match(closedTry.data.message, /paused|closed/i);
    });
  } else {
    const summary = await call("GET", "/owner/summary", { token: ownerToken });
    check("owner summary responds outside hours", () =>
      assert.equal(summary.status, 200, JSON.stringify(summary.data)));
    console.log("  (outside 11–22 IST: order-desk transition checks skipped)");
  }

  // Custom orders: Pending -> Served -> Cash Collected, owner-only,
  // revenue only at Cash Collected.
  const summaryBefore = await call("GET", "/owner/summary", { token: ownerToken });
  const coffee = menuDocs.find((m) => m.name === "Coffee");
  const custTry = await call("POST", "/owner/custom-orders", {
    token,
    body: { items: [{ menuItem: String(coffee._id), variantId: String(coffee.variants[0]._id), qty: 1 }] },
  });
  const customCreated = await call("POST", "/owner/custom-orders", {
    token: ownerToken,
    body: {
      // Legacy fields must be stripped/ignored, not stored or priced.
      source: "walk_in", customerName: "Walk-in guest", discount: 10,
      items: [
        { menuItem: String(coffee._id), variantId: String(coffee.variants[0]._id), qty: 2 },
      ],
      deliveryFee: 16,
    },
  });
  check("custom order: customer 403; owner creates Pending (menu items + delivery fee only)", () => {
    assert.equal(custTry.status, 403);
    assert.equal(customCreated.status, 201, JSON.stringify(customCreated.data));
    assert.equal(customCreated.data.order.status, "pending");
    assert.equal(customCreated.data.order.subtotal, 40); // 2x Coffee 20, server-priced
    assert.equal(customCreated.data.order.deliveryFee, 16);
    assert.equal(customCreated.data.order.total, 56); // discount ignored
    assert.equal(customCreated.data.order.source, undefined);
    assert.equal(customCreated.data.order.customerName, undefined);
  });
  const customId = customCreated.data.order._id;
  const tooBig = await call("POST", "/owner/custom-orders", {
    token: ownerToken, body: { items: [{ name: "Bulk", price: 100, qty: 21 }] },
  });
  const customList = await call("GET", "/owner/custom-orders?status=pending", { token: ownerToken });
  check("custom order caps enforced; pending feed lists it", () => {
    assert.equal(tooBig.status, 400);
    assert.ok(customList.data.orders.some((o) => String(o._id) === String(customId)));
  });
  const customSkip = await call("PATCH", `/owner/custom-orders/${customId}/status`, {
    token: ownerToken, body: { status: "cash_collected" },
  });
  const customServed = await call("PATCH", `/owner/custom-orders/${customId}/status`, {
    token: ownerToken, body: { status: "served" },
  });
  const summaryServed = await call("GET", "/owner/summary", { token: ownerToken });
  check("custom Pending->Served (no skip, no revenue yet, still cash-pending)", () => {
    assert.equal(customSkip.status, 400, JSON.stringify(customSkip.data));
    assert.equal(customServed.data.order.status, "served");
    assert.ok(customServed.data.order.servedAt);
    assert.equal(customServed.data.order.cashCollectedAt, null);
    assert.equal(customServed.data.order.paymentStatus, "pending");
    assert.equal(summaryServed.data.summary.revenueToday,
      summaryBefore.data.summary.revenueToday);
    assert.equal(summaryServed.data.summary.customPendingCount,
      summaryBefore.data.summary.customPendingCount + 1);
  });
  const customCash = await call("PATCH", `/owner/custom-orders/${customId}/status`, {
    token: ownerToken, body: { status: "cash_collected" },
  });
  const summaryAfter = await call("GET", "/owner/summary", { token: ownerToken });
  check("custom Served->Cash Collected marks paid + counts revenue/fees", () => {
    assert.equal(customCash.data.order.status, "cash_collected");
    assert.equal(customCash.data.order.paymentStatus, "paid");
    assert.ok(customCash.data.order.cashCollectedAt);
    assert.equal(
      summaryAfter.data.summary.revenueToday - summaryBefore.data.summary.revenueToday, 56);
    assert.equal(
      summaryAfter.data.summary.deliveryFeesToday - summaryBefore.data.summary.deliveryFeesToday, 16);
    assert.equal(summaryAfter.data.summary.customPendingCount,
      summaryBefore.data.summary.customPendingCount);
  });
  const customUndo = await call("PATCH", `/owner/custom-orders/${customId}/status`, {
    token: ownerToken, body: { status: "served" },
  });
  const customUndo2 = await call("PATCH", `/owner/custom-orders/${customId}/status`, {
    token: ownerToken, body: { status: "pending" },
  });
  check("custom undo steps back Cash Collected->Served->Pending", () => {
    assert.equal(customUndo.data.order.status, "served");
    assert.equal(customUndo.data.order.paymentStatus, "pending");
    assert.equal(customUndo.data.order.cashCollectedAt, null);
    assert.ok(customUndo.data.order.servedAt);
    assert.equal(customUndo2.data.order.status, "pending");
    assert.equal(customUndo2.data.order.servedAt, null);
  });

  // Size/variant pricing: server prices the chosen size, rejects bad variant.
  const chickenNoodles = menuDocs.find((m) => m.name === "Chicken Noodles");
  const full = chickenNoodles.variants.find((v) => v.label === "Full");
  const half = chickenNoodles.variants.find((v) => v.label === "Half");
  const sized = await call("POST", "/owner/custom-orders", {
    token: ownerToken,
    body: { items: [
      { menuItem: String(chickenNoodles._id), variantId: String(full._id), qty: 2 },
      { menuItem: String(chickenNoodles._id), variantId: String(half._id), qty: 1 },
    ], deliveryFee: 0 },
  });
  const badVariant = await call("POST", "/owner/custom-orders", {
    token: ownerToken,
    body: { items: [{ menuItem: String(chickenNoodles._id),
      variantId: String(coffee.variants[0]._id), qty: 1 }] },
  });
  check("custom order size pricing: Full/Half server-priced, invalid variant rejected", () => {
    assert.equal(sized.status, 201, JSON.stringify(sized.data));
    assert.equal(sized.data.order.items[0].variantLabel, "Full");
    assert.equal(sized.data.order.items[0].price, 90);
    assert.equal(sized.data.order.items[1].variantLabel, "Half");
    assert.equal(sized.data.order.items[1].price, 60);
    assert.equal(sized.data.order.subtotal, 240); // 90x2 + 60
    assert.equal(sized.data.order.total, 240);
    assert.equal(badVariant.status, 400);
  });

  // History + shop-day scope: an old (pre-opening) custom order leaves
  // today's tabs but stays in History, unified with customer orders.
  const oldCustom = new CustomOrder({
    orderNumber: "CUST-OLDHISTORY1",
    items: [{ name: "Coffee", variantLabel: "Regular", price: 20, qty: 1 }],
    subtotal: 20, deliveryFee: 0, total: 20,
    status: "cash_collected", paymentStatus: "paid",
  });
  oldCustom.createdAt = new Date(Date.now() - 3 * 24 * 3600e3);
  oldCustom.cashCollectedAt = oldCustom.createdAt;
  await oldCustom.validate();
  customOrders.push(oldCustom);
  const histCustomerOrder = new Order({
    customer: customer._id,
    orderNumber: "WTF-HISTORY1",
    items: [{ menuItem: coffee._id, variantId: coffee.variants[0]._id,
      name: "Coffee", variantLabel: "Regular", price: 20, qty: 1 }],
    subtotal: 20, deliveryFee: 16, total: 36,
    address: { line1: "1 Test Street" },
    whatsappNumber: "+919876543210",
    status: "delivered", paymentStatus: "paid",
  });
  histCustomerOrder.createdAt = new Date(Date.now() - 30 * 60e3);
  await histCustomerOrder.validate();
  orders.push(histCustomerOrder);

  const todayCash = await call("GET", "/owner/custom-orders?status=cash_collected", { token: ownerToken });
  const allCash = await call("GET", "/owner/custom-orders?status=cash_collected&scope=all", { token: ownerToken });
  check("custom tabs = current shop day only; old order excluded, scope=all includes it", () => {
    assert.equal(todayCash.data.scope, "today");
    assert.ok(todayCash.data.businessDayStart);
    assert.ok(!todayCash.data.orders.some((o) => o.orderNumber === "CUST-OLDHISTORY1"));
    assert.ok(allCash.data.orders.some((o) => o.orderNumber === "CUST-OLDHISTORY1"));
  });
  const histCustTry = await call("GET", "/owner/history", { token });
  const history = await call("GET", "/owner/history?limit=50", { token: ownerToken });
  const historyCustom = await call("GET", "/owner/history?type=custom&q=CUST-OLDHISTORY1", { token: ownerToken });
  const historyCustomer = await call("GET", "/owner/history?type=customer&q=WTF-HISTORY1", { token: ownerToken });
  check("history unifies custom + customer orders, newest first, searchable, owner-only", () => {
    assert.equal(histCustTry.status, 403);
    assert.equal(history.status, 200, JSON.stringify(history.data));
    const nums = history.data.entries.map((e) => e.orderNumber);
    assert.ok(nums.includes("CUST-OLDHISTORY1"), nums.join(","));
    assert.ok(nums.includes("WTF-HISTORY1"), nums.join(","));
    const times = history.data.entries.map((e) => new Date(e.createdAt).getTime());
    assert.deepEqual(times, [...times].sort((a, b) => b - a));
    assert.equal(historyCustom.data.entries.length, 1);
    assert.equal(historyCustom.data.entries[0].type, "custom");
    assert.equal(historyCustom.data.entries[0].status, "cash_collected");
    assert.equal(historyCustomer.data.entries.length, 1);
    assert.equal(historyCustomer.data.entries[0].type, "customer");
    assert.equal(historyCustomer.data.entries[0].status, "delivered");
    assert.equal(historyCustomer.data.entries[0].whatsappNumber, "+919876543210");
    assert.ok(history.data.pagination.total >= 2);
  });

  // Shop session + income calendar: cash-collected is in History at
  // once; close + reopen clears custom tabs (fresh session) but not
  // History; calendar daily income includes custom + customer.
  const istKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  const calBefore = await call("GET", `/owner/history/calendar?month=${istKey.slice(0, 7)}`,
    { token: ownerToken });
  const sessionOrder = await call("POST", "/owner/custom-orders", {
    token: ownerToken,
    body: { items: [{ menuItem: String(coffee._id), variantId: String(coffee.variants[0]._id), qty: 1 }],
      deliveryFee: 16 },
  });
  const sessionId = sessionOrder.data.order._id;
  await call("PATCH", `/owner/custom-orders/${sessionId}/status`,
    { token: ownerToken, body: { status: "served" } });
  await call("PATCH", `/owner/custom-orders/${sessionId}/status`,
    { token: ownerToken, body: { status: "cash_collected" } });
  const tabCash = await call("GET", "/owner/custom-orders?status=cash_collected",
    { token: ownerToken });
  const calAfter = await call("GET", `/owner/history/calendar?month=${istKey.slice(0, 7)}`,
    { token: ownerToken });
  const calCustTry = await call("GET", "/owner/history/calendar", { token });
  const histToday = await call("GET", `/owner/history?date=${istKey}&limit=50`,
    { token: ownerToken });
  check("cash-collected in tab+history; calendar income = custom + delivered customer", () => {
    assert.ok(tabCash.data.orders.some((o) => String(o._id) === String(sessionId)));
    assert.equal(calCustTry.status, 403);
    assert.equal(calAfter.status, 200, JSON.stringify(calAfter.data));
    const day = calAfter.data.days.find((d) => d.date === istKey);
    assert.ok(day, JSON.stringify(calAfter.data.days));
    assert.equal(day.income - (calBefore.data.days.find((d) => d.date === istKey)?.income || 0), 36);
    assert.ok(day.customOrders >= 1 && day.customerOrders >= 1, JSON.stringify(day));
    assert.ok(histToday.data.entries.some((e) => String(e.id) === String(sessionId)));
    assert.ok(histToday.data.entries.every((e) =>
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric",
        month: "2-digit", day: "2-digit" }).format(new Date(e.createdAt)) === istKey));
  });
  await call("PATCH", "/owner/settings", { token: ownerToken, body: { isOpen: false } });
  const reopened = await call("PATCH", "/owner/settings",
    { token: ownerToken, body: { isOpen: true } });
  const freshTabs = await call("GET", "/owner/custom-orders?limit=50", { token: ownerToken });
  const histAfterReopen = await call("GET", "/owner/history?limit=50", { token: ownerToken });
  const freshOrderTabs = await call("GET", "/owner/orders?filter=completed&limit=50", { token: ownerToken });
  const orderTabsCustTry = await call("GET", "/owner/orders?filter=new", { token });
  check("close+reopen: fresh custom tabs (openedAt session), history keeps orders", () => {
    assert.ok(reopened.data.settings.openedAt, JSON.stringify(reopened.data.settings));
    assert.equal(freshTabs.data.orders.length, 0, JSON.stringify(freshTabs.data.orders));
    assert.ok(freshTabs.data.sessionStart >= reopened.data.settings.openedAt);
    assert.ok(histAfterReopen.data.entries.some((e) => String(e.id) === String(sessionId)));
  });
  check("close+reopen: fresh customer-order tabs, pre-session order only in History, owner-only", () => {
    assert.equal(orderTabsCustTry.status, 403);
    assert.ok(!freshOrderTabs.data.orders.some((o) => o.orderNumber === "WTF-HISTORY1"),
      JSON.stringify(freshOrderTabs.data.orders.map((o) => o.orderNumber)));
    assert.ok(histAfterReopen.data.entries.some((e) => e.orderNumber === "WTF-HISTORY1"));
  });

  // Expenses: owner-only item + rate + optional note, IST business
  // date set server-side, calendar daily totals, one date's list.
  const expCustTry = await call("POST", "/owner/expenses", {
    token, body: { item: "5 kg chicken", rate: 900 },
  });
  const expAnonTry = await call("GET", "/owner/expenses/calendar");
  const expCustCalTry = await call("GET", "/owner/expenses/calendar", { token });
  const expCreated = await call("POST", "/owner/expenses", {
    token: ownerToken, body: { item: " 5 kg chicken ", rate: 900, note: "morning market" },
  });
  check("expense: customer 403 / anon 401; owner creates with IST date, trimmed item", () => {
    assert.equal(expCustTry.status, 403);
    assert.equal(expAnonTry.status, 401);
    assert.equal(expCustCalTry.status, 403);
    assert.equal(expCreated.status, 201, JSON.stringify(expCreated.data));
    assert.equal(expCreated.data.expense.item, "5 kg chicken");
    assert.equal(expCreated.data.expense.rate, 900);
    assert.equal(expCreated.data.expense.note, "morning market");
    // Business date is today in Asia/Kolkata, whatever the server TZ is.
    assert.equal(expCreated.data.expense.date, istKey);
  });
  const expBadBodies = [
    { item: "", rate: 100 },
    { item: "Eggs", rate: 0 },
    { item: "Eggs", rate: -50 },
    { item: "Eggs", rate: "100" },
    { item: "Eggs", rate: 100001 },
    { item: "Eggs", rate: 100, date: "2020-01-01" }, // date is server-set
    { item: "Eggs", rate: 100, category: "Ingredients" },
    { item: "Eggs", rate: 100, note: "x".repeat(301) },
  ];
  const expBadStatuses = [];
  for (const body of expBadBodies) {
    expBadStatuses.push((await call("POST", "/owner/expenses", { token: ownerToken, body })).status);
  }
  check("expense validation: empty item, bad rate, extra fields, long note all 400", () =>
    assert.deepEqual(expBadStatuses, expBadBodies.map(() => 400), `statuses=${expBadStatuses}`));

  // Seed past expenses directly (fixed month) for calendar/list checks.
  for (const seed of [
    { item: "5 kg chicken", rate: 900, note: "", date: "2020-01-15" },
    { item: "Eggs", rate: 180, note: "2 trays", date: "2020-01-15" },
    { item: "Packaging", rate: 250, note: "", date: "2020-01-16" },
  ]) {
    const doc = new Expense(seed);
    doc.createdAt = new Date(`${seed.date}T10:00:00+05:30`);
    doc.updatedAt = doc.createdAt;
    await doc.validate();
    expenses.push(doc);
  }
  const expCal = await call("GET", "/owner/expenses/calendar?month=2020-01", { token: ownerToken });
  const expDay = await call("GET", "/owner/expenses?date=2020-01-15", { token: ownerToken });
  const expEmptyDay = await call("GET", "/owner/expenses?date=2020-01-20", { token: ownerToken });
  const expBadMonth = await call("GET", "/owner/expenses/calendar?month=2020-13", { token: ownerToken });
  const expBadDate = await call("GET", "/owner/expenses?date=2020-02-31", { token: ownerToken });
  const expTodayCal = await call("GET", `/owner/expenses/calendar?month=${istKey.slice(0, 7)}`,
    { token: ownerToken });
  check("expense calendar: daily totals + month total; date list; empty day; bad month/date 400", () => {
    assert.equal(expCal.status, 200, JSON.stringify(expCal.data));
    assert.deepEqual(expCal.data.days, [
      { date: "2020-01-15", total: 1080, count: 2 },
      { date: "2020-01-16", total: 250, count: 1 },
    ]);
    assert.equal(expCal.data.monthTotal, 1330);
    assert.equal(expDay.data.total, 1080);
    assert.deepEqual(expDay.data.expenses.map((e) => e.item), ["5 kg chicken", "Eggs"]);
    assert.deepEqual(expEmptyDay.data.expenses, []);
    assert.equal(expEmptyDay.data.total, 0);
    assert.equal(expBadMonth.status, 400);
    assert.equal(expBadDate.status, 400);
    const today = expTodayCal.data.days.find((d) => d.date === istKey);
    assert.ok(today && today.total >= 900, JSON.stringify(expTodayCal.data.days));
  });

  // Revenue: Date | Sell | Expenses | Revenue for an IST range.
  // Sell reuses the History-calendar rule (customer on delivery/cash
  // collection, custom only at Cash Collected); seed a fixed Feb 2020
  // window so the maths is exact, including a zero-sell negative day.
  const revItem = { menuItem: coffee._id, variantId: coffee.variants[0]._id,
    name: "Coffee", variantLabel: "Regular", price: 20, qty: 1 };
  const seedOrder = async (fields) => {
    const doc = new Order({
      customer: customer._id, items: [revItem],
      address: { line1: "1 Test Street" }, whatsappNumber: "+919876543210",
      ...fields,
    });
    await doc.validate();
    orders.push(doc);
    return doc;
  };
  const seedCustom = async (fields, { legacy = false } = {}) => {
    const doc = new CustomOrder({
      items: [{ name: "Coffee", variantLabel: "Regular", price: 20, qty: 1 }],
      ...fields,
    });
    await doc.validate();
    if (legacy) doc.status = "completed"; // pre-enum legacy doc
    customOrders.push(doc);
    return doc;
  };
  // 2020-02-10 Sell = 200 (delivered+paid) + 100 (custom cash) = 300.
  await seedOrder({ orderNumber: "WTF-REV1", subtotal: 184, deliveryFee: 16, total: 200,
    status: "delivered", paymentStatus: "paid",
    collectedAt: new Date("2020-02-10T12:00:00+05:30") });
  await seedOrder({ orderNumber: "WTF-REV2", subtotal: 999, deliveryFee: 0, total: 999,
    status: "delivered", paymentStatus: "pending" }); // unpaid: no Sell
  await seedOrder({ orderNumber: "WTF-REV3", subtotal: 500, deliveryFee: 0, total: 500,
    status: "pending", paymentStatus: "pay_later" }); // not delivered
  await seedOrder({ orderNumber: "WTF-REV4", subtotal: 500, deliveryFee: 0, total: 500,
    status: "rejected", paymentStatus: "pay_later" }); // rejected
  await seedCustom({ orderNumber: "CUST-REV1", subtotal: 100, deliveryFee: 0, total: 100,
    status: "cash_collected", paymentStatus: "paid",
    cashCollectedAt: new Date("2020-02-10T18:00:00+05:30") });
  await seedCustom({ orderNumber: "CUST-REV2", subtotal: 700, deliveryFee: 0, total: 700,
    status: "served", paymentStatus: "pending",
    servedAt: new Date("2020-02-10T13:00:00+05:30") }); // served only: no Sell
  // 2020-02-12 Sell = 50 via a legacy completed custom order.
  await seedCustom({ orderNumber: "CUST-REV3", subtotal: 50, deliveryFee: 0, total: 50,
    status: "cash_collected", paymentStatus: "paid",
    completedAt: new Date("2020-02-12T12:00:00+05:30") }, { legacy: true });
  for (const seed of [
    { item: "Chicken", rate: 120, note: "", date: "2020-02-10" },
    { item: "Eggs", rate: 80, note: "", date: "2020-02-11" }, // negative day
    { item: "Outside range", rate: 999, note: "", date: "2020-02-13" },
  ]) {
    const doc = new Expense(seed);
    doc.createdAt = new Date(`${seed.date}T10:00:00+05:30`);
    doc.updatedAt = doc.createdAt;
    await doc.validate();
    expenses.push(doc);
  }
  const revCustTry = await call("GET", "/owner/revenue?from=2020-02-10&to=2020-02-12", { token });
  const revAnonTry = await call("GET", "/owner/revenue?from=2020-02-10&to=2020-02-12");
  const revenue = await call("GET", "/owner/revenue?from=2020-02-10&to=2020-02-12",
    { token: ownerToken });
  const revHistCal = await call("GET", "/owner/history/calendar?month=2020-02",
    { token: ownerToken });
  check("revenue: Sell rules + expenses + negative day + totals; agrees with History calendar", () => {
    assert.equal(revCustTry.status, 403);
    assert.equal(revAnonTry.status, 401);
    assert.equal(revenue.status, 200, JSON.stringify(revenue.data));
    assert.deepEqual(revenue.data.days, [
      { date: "2020-02-10", sell: 300, expenses: 120, revenue: 180 },
      { date: "2020-02-11", sell: 0, expenses: 80, revenue: -80 },
      { date: "2020-02-12", sell: 50, expenses: 0, revenue: 50 },
    ]);
    assert.deepEqual(revenue.data.totals, { sell: 350, expenses: 200, revenue: 150 });
    // Same Sell definition as the History calendar daily income.
    const hist = Object.fromEntries(revHistCal.data.days.map((d) => [d.date, d.income]));
    assert.equal(hist["2020-02-10"], 300);
    assert.equal(hist["2020-02-12"], 50);
  });
  const revBadPaths = [
    "/owner/revenue", // missing from/to
    "/owner/revenue?from=2020-02-31&to=2020-03-01", // not a real date
    "/owner/revenue?from=2020-02-12&to=2020-02-10", // reversed
    "/owner/revenue?from=2020-01-01&to=2021-01-01", // 367 days > cap
    "/owner/revenue?from=10-02-2020&to=2020-02-12", // wrong format
  ];
  const revBadStatuses = [];
  for (const path of revBadPaths) {
    revBadStatuses.push((await call("GET", path, { token: ownerToken })).status);
  }
  const revMaxRange = await call("GET", "/owner/revenue?from=2020-01-01&to=2020-12-31",
    { token: ownerToken });
  check("revenue validation: missing/bad/reversed/oversized range 400; 366 days ok", () => {
    assert.deepEqual(revBadStatuses, revBadPaths.map(() => 400), `statuses=${revBadStatuses}`);
    assert.equal(revMaxRange.status, 200, JSON.stringify(revMaxRange.data).slice(0, 200));
    assert.equal(revMaxRange.data.days.length, 366);
  });


  // Web Push: owner-only subscriptions, VAPID from env, mock sender.
  console.log("Owner Web Push (lock-screen order alerts)");
  const pushKeys = { p256dh: "A".repeat(87), auth: "B".repeat(22) };
  const fcmEndpoint = "https://fcm.googleapis.com/fcm/send/test-endpoint-1";
  // No VAPID env yet: config says so, subscribe/test refuse cleanly.
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_SUBJECT;
  const pushCfgOff = await call("GET", "/owner/push/config", { token: ownerToken });
  const pushSubOff = await call("POST", "/owner/push/subscribe", {
    token: ownerToken, body: { endpoint: fcmEndpoint, keys: pushKeys },
  });
  check("push unconfigured: config false, subscribe 503, orders unaffected", () => {
    assert.equal(pushCfgOff.status, 200);
    assert.equal(pushCfgOff.data.configured, false);
    assert.equal(pushCfgOff.data.publicKey, null);
    assert.equal(pushSubOff.status, 503);
  });
  // Test-only VAPID keys generated at runtime — never committed.
  const vapid = generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
  process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
  process.env.VAPID_SUBJECT = "mailto:owner@example.com";
  const pushCfgOn = await call("GET", "/owner/push/config", { token: ownerToken });
  const pushCustTry = await call("GET", "/owner/push/config", { token });
  const pushAnonTry = await call("POST", "/owner/push/test");
  check("push config: public key to owner only; customer 403, anon 401", () => {
    assert.equal(pushCfgOn.data.configured, true);
    assert.equal(pushCfgOn.data.publicKey, vapid.publicKey);
    assert.equal(pushCustTry.status, 403);
    assert.equal(pushAnonTry.status, 401);
  });
  const pushBadBodies = [
    { endpoint: "http://fcm.googleapis.com/fcm/send/x", keys: pushKeys }, // not https
    { endpoint: "https://evil.example.com/push", keys: pushKeys }, // SSRF host
    { endpoint: "https://fcm.googleapis.com.evil.example/x", keys: pushKeys },
    { endpoint: fcmEndpoint, keys: { p256dh: "short", auth: pushKeys.auth } },
    { endpoint: fcmEndpoint, keys: { p256dh: pushKeys.p256dh, auth: "!!bad!!" } },
    { endpoint: fcmEndpoint, keys: pushKeys, extra: true },
    { endpoint: fcmEndpoint },
  ];
  const pushBadStatuses = [];
  for (const body of pushBadBodies) {
    pushBadStatuses.push(
      (await call("POST", "/owner/push/subscribe", { token: ownerToken, body })).status);
  }
  const pushSubOk = await call("POST", "/owner/push/subscribe", {
    token: ownerToken, body: { endpoint: fcmEndpoint, keys: pushKeys },
  });
  const pushSubAgain = await call("POST", "/owner/push/subscribe", {
    token: ownerToken, body: { endpoint: fcmEndpoint, keys: pushKeys },
  });
  check("push subscribe validation 400s; valid upserts once (no double-ring)", () => {
    assert.deepEqual(pushBadStatuses, pushBadBodies.map(() => 400),
      `statuses=${pushBadStatuses}`);
    assert.equal(pushSubOk.status, 201, JSON.stringify(pushSubOk.data));
    assert.equal(pushSubAgain.status, 201);
    assert.equal(pushSubs.length, 1);
  });
  // Mock sender: capture payloads, then fail, then expire (410).
  const sentPayloads = [];
  setPushSenderForTests(async (sub, payload) => { sentPayloads.push({ sub, payload }); });
  const pushTest = await call("POST", "/owner/push/test", { token: ownerToken });
  const fakeOrder = {
    _id: "order123", total: 241,
    items: [{ qty: 2 }, { qty: 1 }],
    whatsappNumber: "+919999999999", address: { line1: "Secret Street" },
  };
  await notifyOwnerNewOrder(fakeOrder);
  check("push test + new-order payload: items/total only, no phone/address", () => {
    assert.equal(pushTest.status, 200, JSON.stringify(pushTest.data));
    assert.equal(sentPayloads.length, 2);
    const payload = sentPayloads[1].payload;
    assert.equal(payload.title, "New order — WTF");
    assert.match(payload.body, /3 items/);
    assert.match(payload.body, /₹241/);
    assert.equal(payload.tag, "wtf-order-order123");
    assert.equal(payload.url, "/owner/orders");
    assert.ok(!JSON.stringify(payload).includes("9999999999"));
    assert.ok(!JSON.stringify(payload).includes("Secret"));
    assert.deepEqual(buildNewOrderPayload(fakeOrder), payload);
  });
  // Amit 2026-12-27: same account's second order must notify again.
  if (isOpenAt()) {
    // Fresh account: the main test customer already spent the
    // 10/hour order rate limit on earlier checks.
    const repeatCustomer = new Customer({
      email: "repeat@example.com", firstName: "Repeat", lastName: "Customer",
      whatsappNumber: "+919111111111", ageVerified: true, emailVerified: true,
    });
    await repeatCustomer.validate();
    registerCustomer(repeatCustomer);
    const repeatToken = signCustomerToken(repeatCustomer);
    const repeatAddr = await call("POST", "/profile/addresses", {
      token: repeatToken,
      body: {
        label: "Home", line1: "College Street", area: "College Street",
        pincode: "700073", lat: 22.5816, lng: 88.3639,
      },
    });
    const repeatBody = { ...orderBody, addressId: repeatAddr.data.addresses[0]._id };
    const beforePush = sentPayloads.length;
    const again1 = await call("POST", "/orders", { token: repeatToken, body: repeatBody });
    const again2 = await call("POST", "/orders", { token: repeatToken, body: repeatBody });
    await new Promise((r) => setTimeout(r, 100)); // push is fire-and-forget
    const ownerNew = await call("GET", "/owner/orders?filter=new", { token: ownerToken });
    const ownerSum = await call("GET", "/owner/summary", { token: ownerToken });
    check("same account second order: created, in owner New, pending IDs, push rings twice", () => {
      assert.equal(again1.status, 201, JSON.stringify(again1.data));
      assert.equal(again2.status, 201, JSON.stringify(again2.data));
      const id1 = String(again1.data.order._id);
      const id2 = String(again2.data.order._id);
      assert.notEqual(id1, id2);
      assert.ok(ownerNew.data.orders.some((o) => String(o._id) === id1));
      assert.ok(ownerNew.data.orders.some((o) => String(o._id) === id2));
      assert.ok(ownerSum.data.summary.pendingOrderIds.includes(id1));
      assert.ok(ownerSum.data.summary.pendingOrderIds.includes(id2));
      const fresh = sentPayloads.slice(beforePush);
      assert.equal(fresh.length, 2, `push payloads=${fresh.length}`);
      assert.notEqual(fresh[0].payload.tag, fresh[1].payload.tag);
    });
  }
  setPushSenderForTests(async () => { throw new Error("push service down"); });
  const failedNotify = await notifyOwnerNewOrder(fakeOrder);
  check("push failure never throws (order creation cannot fail on push)", () => {
    assert.equal(failedNotify.sent, 0);
    assert.equal(failedNotify.failed, 1);
    assert.equal(pushSubs.length, 1); // transient failure keeps the sub
  });
  setPushSenderForTests(async () => {
    const err = new Error("Gone"); err.statusCode = 410; throw err;
  });
  const expiredNotify = await notifyOwnerNewOrder(fakeOrder);
  check("410 from push service deletes the dead subscription", () => {
    assert.equal(expiredNotify.removed, 1);
    assert.equal(pushSubs.length, 0);
  });
  const pushTestNone = await call("POST", "/owner/push/test", { token: ownerToken });
  check("push test with no subscribed device is a clear 400", () =>
    assert.equal(pushTestNone.status, 400));
  setPushSenderForTests(null);
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_SUBJECT;

  const spamStatuses = [];
  for (let i = 0; i < 6; i += 1) {
    const r = await call("POST", "/orders", { token, body: orderBody });
    spamStatuses.push(r.status);
  }
  check("order creation rate limit kicks in (429)", () =>
    assert.ok(spamStatuses.includes(429), `statuses=${spamStatuses}`));

  const page = await call("GET", "/orders?limit=1&offset=0", { token });
  check("GET /orders paginated with backward-compatible fields", () => {
    assert.equal(page.status, 200);
    assert.ok(page.data.ongoing.length + page.data.past.length <= 1);
    assert.equal(page.data.pagination.limit, 1);
    assert.equal(typeof page.data.pagination.total, "number");
  });

  console.log("WhatsApp change verification + session revocation");
  const waChange = await call("PATCH", "/profile/whatsapp", {
    token, body: { whatsappNumber: "+919333333333", altWhatsappNumber: null },
  });
  check("WhatsApp change requires email OTP, number unchanged until verified", () => {
    assert.equal(waChange.status, 200, JSON.stringify(waChange.data));
    assert.equal(waChange.data.verificationRequired, true);
    assert.equal(customer.whatsappNumber, "+919876543210");
  });
  await new Promise((r) => setTimeout(r, 50)); // OTP mail is fire-and-forget
  const waOtp = lastOtpFor("amit@example.com", "whatsapp_change");
  const waVerify = await call("POST", "/profile/whatsapp/verify", {
    token, body: { otp: waOtp },
  });
  check("WhatsApp change applies after OTP proof", () => {
    assert.equal(waVerify.status, 200, JSON.stringify(waVerify.data));
    assert.equal(customer.whatsappNumber, "+919333333333");
  });

  const logout = await call("POST", "/auth/customer/logout", { token });
  const meAfterLogout = await call("GET", "/auth/customer/me", { token });
  check("logout revokes token (reuse after logout is 401)", () => {
    assert.equal(logout.status, 200);
    assert.equal(meAfterLogout.status, 401);
  });

  const noAuth = await call("GET", "/orders");
  check("unauthenticated /orders is 401", () => assert.equal(noAuth.status, 401));

  console.log(`\nAll ${passed} smoke checks passed ✅`);
} finally {
  server.close();
  await mongoose.disconnect().catch(() => {});
}
