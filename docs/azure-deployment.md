# WTF on Azure App Service

Trial deployment on Azure for Students ($100 credit, Basic B1 plan).
No custom domain during the trial — the `azurewebsites.net` links are
the shop links until the owner starts paying.

## Resources (already created)

| Resource | Value |
| --- | --- |
| Resource group | `wtf-rg` |
| App Service plan | `wtf-plan` (Basic B1, Linux, India South Central) |
| Client app | `wtf-client` — https://wtf-client-h7hydbdtcha3ehab.indiasouthcentral-01.azurewebsites.net |
| Server app | `wtf-server` — https://wtf-server-cmdbhschh0ejeud2.indiasouthcentral-01.azurewebsites.net |
| Runtime | Node 22 LTS (both apps) |
| Database | MongoDB Atlas M0 (free) |

Both apps share one B1 plan, so hosting is ~$13.14/month total from
the student credit (~7.5 months). When credit runs low, migrate before
it hits zero — with no card attached, Azure disables the subscription
instead of billing.

## How login cookies stay working

Client and server are different domains. If the browser called the
server domain directly, the httpOnly JWT cookie would be cross-site
and login would break. Instead:

- The browser only ever calls `/api/...` on the **client** domain
  (`client/lib/axios.js` uses a relative `/api` base URL).
- `client/next.config.ts` rewrites `/api/:path*` to
  `${API_INTERNAL_URL}/api/:path*` on the server app.
- The cookie is therefore set on the client domain: first-party,
  `COOKIE_SAMESITE=lax` works, no cross-site cookie problems.

`API_INTERNAL_URL` is read at **build time** (it is baked into the
rewrite rules), so it lives in
`.github/workflows/deploy-client-azure.yml`, not only in Azure app
settings. If the server URL ever changes, update the workflow and
redeploy the client. Do **not** set `NEXT_PUBLIC_API_URL` on Azure —
that bypasses the rewrite and reintroduces the cross-site cookie.

## One-time setup

### 1. Publish profiles → GitHub secrets

For each app (`wtf-client`, `wtf-server`) in the Azure portal:

1. App → **Configuration → General settings** → turn **Basic Auth
   Publishing Credentials** to **On** and Save. (Publish-profile
   deployment fails while this is disabled.)
2. App → **Overview → Download publish profile**. Keep the file
   private — it contains deployment credentials.
3. GitHub repo → **Settings → Secrets and variables → Actions** →
   add the file contents as:
   - `AZURE_CLIENT_PUBLISH_PROFILE`
   - `AZURE_SERVER_PUBLISH_PROFILE`

Never commit publish profiles or paste them into chat/issues.

### 2. Client app settings (`wtf-client`)

App → **Settings → Environment variables** (Application settings):

| Name | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOSTNAME` | `0.0.0.0` |
| `SCM_DO_BUILD_DURING_DEPLOYMENT` | `false` |

`HOSTNAME=0.0.0.0` matters: Azure sets `HOSTNAME` to the container
id, and the Next.js standalone server would otherwise bind to that
instead of listening for platform traffic. `PORT` is provided by
Azure — do not set it. `API_INTERNAL_URL` is a build-time value (see
above); setting it here is harmless but does not change rewrites.

App → **Configuration → General settings**:

- **Startup Command:** `node server.js`
- **Always On:** On
- **HTTPS Only:** On
- **Health check path** (Monitoring → Health check): `/`

### 3. Server app settings (`wtf-server`)

| Name | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `MONGO_URI` | Atlas connection string (with database name) |
| `JWT_SECRET` | Random string, at least 32 chars (`openssl rand -hex 32`) |
| `GMAIL_USER` | Sender Gmail for email OTP |
| `GMAIL_APP_PASSWORD` | Gmail app password (requires 2-step verification) |
| `OWNER_EMAIL` | `wtf.tasty.support@gmail.com` |
| `CORS_ORIGINS` | `https://wtf-client-h7hydbdtcha3ehab.indiasouthcentral-01.azurewebsites.net` |
| `TRUST_PROXY` | `1` |
| `COOKIE_SAMESITE` | `lax` |
| `SCM_DO_BUILD_DURING_DEPLOYMENT` | `false` |

Optional: `GOOGLE_CLIENT_ID` (Google sign-in; endpoint returns 503
when unset), `SHOP_NAME`, `SHOP_ADDRESS`, `SHOP_LAT`, `SHOP_LNG`
(seed values only — owner Settings win after first run).

Notes:

- The server refuses to start in production without `MONGO_URI`,
  a strong `JWT_SECRET`, `CORS_ORIGINS`, and real Gmail credentials
  (`server/src/config/env.js`). That is intentional fail-fast.
- `TRUST_PROXY=1` is correct here because Azure's front end is the
  known reverse proxy in front of the app; it makes IP rate limits
  see the real client IP.
- `PORT` is provided by Azure — do not set it.
- Keep `COOKIE_SAMESITE=lax`. `none` is only for cross-site
  client/API setups, which the rewrite deliberately avoids.

App → **Configuration → General settings**:

- **Startup Command:** `node src/server.js`
- **Always On:** On
- **HTTPS Only:** On
- **Health check path:** `/api/health`

### 4. MongoDB Atlas network access

Azure App Service outbound IPs are not a single fixed address on the
B1 plan, so Atlas **Network Access** must allow connections from
Azure. For the trial, add `0.0.0.0/0` (allow from anywhere) and rely
on a strong database user password; tighten this if/when the app
moves to a plan with fixed outbound IPs or VNet integration. Create a
dedicated database user for the app — do not reuse an Atlas admin
login in `MONGO_URI`.

### 5. Seed the menu (once)

Against the production database, from a machine with the production
`MONGO_URI` in `server/.env`:

```bash
cd server
npm run seed:menu
```

## Deploying

> **One manual step first:** the two workflow files
> (`.github/workflows/deploy-client-azure.yml` and
> `.github/workflows/deploy-server-azure.yml`) could not be pushed by
> the Muse GitHub App — it does not have the *workflows* permission,
> and GitHub rejects workflow files from apps without it. Add them
> once via the GitHub web UI (Add file → Create new file, paste the
> contents), or grant the app the workflows permission in the
> repository's GitHub App installation settings and push again.
> Everything else in this change is already in the PR.

Once the workflow files are on `main`, merging deploys automatically:

- Changes under `client/**` → `deploy-client-azure.yml` builds the
  Next.js standalone bundle in CI and zip-deploys it to `wtf-client`.
- Changes under `server/**` → `deploy-server-azure.yml` installs
  production dependencies in CI and zip-deploys `server/` to
  `wtf-server`.

Both workflows can also be run manually (**Actions → workflow → Run
workflow**). CI does the building because the shared B1 instance
(1.75 GB RAM) should serve traffic, not compile Next.js.

First deploy order: deploy the **server** first, confirm
`https://wtf-server-cmdbhschh0ejeud2.indiasouthcentral-01.azurewebsites.net/api/health`
returns `{"success":true,...}`, then deploy the client.

## Live test-order checklist

1. Open the client URL; menu loads with real items (not an empty page).
2. `https://<client>/api/health` returns success — proves the rewrite.
3. Sign up / log in with email OTP; refresh the page — still logged
   in (proves the first-party cookie survives).
4. Save an address with a map pin; delivery fee preview matches the
   rule (free ≤ 1.5 km, then ₹16 × total distance).
5. Place a Cash on Delivery order; it appears in the owner **New**
   tab within one polling cycle (~30 s).
6. Log in as `OWNER_EMAIL`; advance the stepper Pending → Accepted →
   Preparing → Out for delivery → Delivered; customer tracking
   reflects each step.
7. Revenue/History/calendar show the delivered order; custom order
   Pending → Served → Cash Collected also lands in History.
8. Set the real shop address/pin in Owner → Settings before sharing
   the link with real customers.
9. Restart both apps once (portal → Restart) and confirm the site
   comes back and login still works.

## Local development (unchanged)

```bash
cd server && npm run dev     # Express on :5000
cd client && npm run dev     # Next.js on :3000, /api proxied to :5000
```

No env vars are needed locally: the rewrite defaults to
`http://localhost:5000`. Set `API_INTERNAL_URL` only to point the
client at a different Express origin.
