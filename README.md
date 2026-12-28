# WTF — Wow Tasty Food 🥟

Big flavour, small prices. Kolkata-style rolls, momo, noodles, coffee and
more — every item ₹100 or less. Open daily 11 AM – 10 PM IST.

- `client/` — Next.js 16 + React 19 + Tailwind 4 customer app
  (menu with swipeable category rail, cart drawer, checkout, order
  tracking/cancel, left profile aside, map address picker)
- `server/` — Node + Express + MongoDB APIs in one server: customer
  (email-OTP/Google auth, menu, orders, profile + addresses) and owner
  (settings, order desk, custom orders, menu management) under `/api/owner/*`.
- Owner UI lives in the same client at `/owner` (dashboard, orders,
  custom orders, menu, settings). When the owner is logged in the
  customer system disappears entirely (no cart, Deliver to, My Orders,
  saved addresses or previous orders) and login lands on `/owner`.

## Run locally

You need Node 20.9+ and a MongoDB database (local or Atlas).

### 1. Server

```bash
cd server
cp .env.example .env   # fill in MONGO_URI, JWT_SECRET, Gmail OTP creds
npm install
npm run seed:menu      # seeds the 19-item menu
npm run dev            # http://localhost:5000  (GET /api/health)
```

### 2. Client

```bash
cd client
cp .env.example .env.local
npm install
npm run dev            # http://localhost:3000
```

## Environment variables

Server (`server/.env`): `PORT`, `MONGO_URI`, `JWT_SECRET`, `OWNER_EMAIL`
(the one email that gets owner access — see below)
(required, ≥32 random chars — the server refuses to start with a
placeholder), `CORS_ORIGINS` (comma-separated, include the client
origin), `GMAIL_USER` + `GMAIL_APP_PASSWORD` (email OTP), optional
`GOOGLE_CLIENT_ID`, and `SHOP_LAT` + `SHOP_LNG` (shop pin for
delivery fees — replace the placeholder). Optional hardening:
`TRUST_PROXY=1` only behind a known reverse proxy, and
`COOKIE_SAMESITE` (`lax` default; `none` only for cross-site
client/API over HTTPS).

Client (`client/.env.local`): `NEXT_PUBLIC_API_URL` (server origin,
no trailing `/api`), optional `NEXT_PUBLIC_GOOGLE_CLIENT_ID`
(enables the Google sign-in button).

## Business rules

- Ordering hours: 11:00–22:00 Asia/Kolkata, enforced on the server
  when an order is created and reflected in the UI.
- Delivery: **free within 1.5 km of the shop, otherwise ₹12/km**
  on the total distance (`round(distanceKm × 12)`), measured
  shop → customer map pin (haversine). Addresses without a pin
  cannot order until one is dropped. Constants: `FREE_RADIUS_KM`
  and `PER_KM_RATE` in `server/src/utils/pricing.js`. The server
  recalculates; checkout previews via public `GET /api/config`.
  The shop address is a **placeholder for now** (Esplanade,
  Kolkata): the owner will set the real shop address in the owner
  app later, once the owner backend/settings exist. Until then it
  can be set via `SHOP_NAME`/`SHOP_ADDRESS`/`SHOP_LAT`/`SHOP_LNG`
  in `server/.env` only as a seed; after first run the owner-set
  ShopSettings record (name/address/pin/hours/open-closed, edited in
  Owner > Settings) is what `GET /api/config`, delivery fees and
  business-hours checks read.
- Payment: **Cash on Delivery only** (`paymentMethod: "cod"`,
  `paymentStatus: "pay_later"`). The owner delivers the food
  himself — there are no delivery riders.
- Cancellation: only while the order is `pending` (before the
  restaurant accepts it).
- Addresses: up to 5 saved per customer, with map pin (lat/lng),
  area and PIN code; one is picked per order at checkout.
- Offers/coupons and low-stock alerts are planned for later.

## Owner access

There is no separate owner login or signup. Set `OWNER_EMAIL` in
`server/.env` to the shop email (e.g. `wtf.tasty.support@gmail.com`),
then log in through the normal email-OTP login with that address: the
session gets owner access (`isOwner` in `/api/auth/customer/me`, Owner
link in the UI, `/api/owner/*` APIs). Every other email is a regular
customer, and owner APIs re-check the email against `OWNER_EMAIL` on
every request — changing the env var (and restarting) moves owner
access and locks out the old email. Unset `OWNER_EMAIL` disables owner
access entirely. `OWNER_EMAIL` is where the owner OTP is *received*;
`GMAIL_USER`/`GMAIL_APP_PASSWORD` are the *sender* credentials (they
may be the same account). Turn on 2-step verification for the owner
inbox — whoever controls it controls the shop.

Owner APIs (all require owner session): `GET /api/owner/summary`
(today IST: orders, delivered revenue, pending/in-progress counts),
`GET|PATCH /api/owner/settings`, `GET /api/owner/orders?filter=new|completed|rejected` (new = all in-progress; tabs show only the current shop session, older orders in History),
`GET /api/owner/orders/:id`, `PATCH /api/owner/orders/:id/status`
(pending→accepted→preparing→out_for_delivery→delivered, or rejected
from pending/accepted; delivering marks COD paid/collected),
`PATCH /api/owner/orders/:id/cash-collected`,
`GET|POST /api/owner/custom-orders`, `PATCH /api/owner/custom-orders/:id/status`
(owner-created custom orders: menu items + delivery fee only; tracked
Pending → Served → Cash Collected, one step at a time; revenue counts
only at Cash Collected; the list defaults to `scope=today` — current
shop session only: toggling Closed → Open sets `openedAt` and the tabs
start fresh, previous session orders live in History; `openedAt` unset
falls back to the shop-day start IST),
`GET /api/owner/history?type=all|custom|customer&q=&date=YYYY-MM-DD&limit=&offset=`
(every order ever, custom + customer unified newest-first, read-only;
cash-collected orders appear immediately),
`GET /api/owner/history/calendar?month=YYYY-MM`
(daily income per IST date: delivered customer orders + cash-collected
custom orders, delivery fees included; powers the History calendar),
`GET|POST /api/owner/menu`, `DELETE /api/owner/menu/:id`
(soft delete), `PATCH /api/owner/menu/:id/availability`. Menu items
cannot be edited — delete and re-add to change one.
Not yet built: expenses, customers
list, notifications.

## Smoke test

```bash
cd server
npm run test:smoke     # real app + validators, DB stubbed in memory
```

## Security notes

- Sessions are 7-day JWTs in an HttpOnly cookie; logout revokes all
  previously issued tokens (token version). Mutating API requests
  must send `X-Requested-With: XMLHttpRequest` (CSRF defence; the
  client does this automatically).
- Signup/login responses are generic (no account enumeration);
  profile data is applied only after OTP verification. Changing a
  WhatsApp number requires an email OTP.
- Order abuse caps: max 10 lines, 20 qty/line, 50 units, ₹2,000
  subtotal, 15 km delivery radius, plus per-customer/IP rate limits
  (`server/src/utils/orderLimits.js`).
- Security headers via helmet (API) and Next `headers()` (client).
