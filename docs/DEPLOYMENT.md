# Deployment and integration runbook

## Development

Run the README setup commands. Use either the native Windows replica set or Docker MongoDB on port 27018. Starting both on the same port fails. `docker compose up -d --build` runs the complete stack after `node scripts/setup.mjs`. Seed the container with `docker compose exec backend node dist/seed.js`. Generated account files are inside the backend container's `.local` directory. Mount a private volume if they need to survive replacement.

## Free practice deployment

Use one [Render Free web service](https://render.com/docs/free), one [Vercel Hobby project](https://vercel.com/docs/plans/hobby), and your existing free Atlas cluster. Use sample orders and test data only. [Vercel Hobby](https://vercel.com/legal/terms) is for personal or non-commercial use. Stop if a dashboard asks for a paid upgrade. Render Free sleeps after 15 idle minutes. The first request after sleep can take about a minute. Background work pauses while the service sleeps.

### 1. Prepare MongoDB Atlas

Keep the cluster name (for example, **Cluster0**). The database inside it will be called `fresh_shope`. Use a new empty database for this guide. For a legacy inventory, check the currency before migration. Prices default to NPR paisa. Only set `INITIAL_CATALOG_CURRENCY=INR` on first startup for an entirely INR catalog that has never been migrated. Back up existing data before using a database that already contains orders or inventory.

1. In Atlas, create a password database user with read and write permissions for `fresh_shope`. Store the password privately. Use a new password if one was ever shared.
2. Choose **Connect > Drivers > Node.js**. Copy the connection string. Keep the hostname that Atlas gives you. Replace the password placeholder, URL-encoding any reserved characters. Put the database name after the final slash and before the question mark. Preserve any other options Atlas supplies.
3. The following is a template. Replace the username, password and host privately in Render.

```text
mongodb+srv://USERNAME:PASSWORD@YOUR-CLUSTER.mongodb.net/fresh_shope?retryWrites=true&w=majority
```

### 2. Create the backend on Render

Open the prepared Blueprint if you have one. Otherwise choose **New > Blueprint** in Render, select this GitHub repository, branch `main`, and the root [render.yaml](../render.yaml). Keep exactly **one Free web service**. It uses [backend/Dockerfile](../backend/Dockerfile) with the repository root as its build context. Render supplies the port and generates a private signing secret.

Fill in the three requested settings in Render only.

| Render setting | What to enter |
| --- | --- |
| `MONGODB_URI` | Your full Atlas string from step 1 |
| `CLIENT_URL` | Temporarily enter `https://setup.invalid` until step 4 |
| `BOOTSTRAP_ADMIN_PASSWORD` | A new private password of 16 to 128 characters for your shop administrator, different from the database password |

Apply the Blueprint. As soon as the service appears, open **Connect > Outbound**. Copy each [Render outbound IP range](https://render.com/docs/outbound-ip-addresses) into the Atlas project's [IP Access List](https://www.mongodb.com/docs/atlas/security/ip-access-list/). The IP of your computer only covers local access. Avoid opening access to the whole internet. If the first deployment timed out, deploy the latest commit again once Atlas shows the ranges as active.

Copy the service URL ending in `.onrender.com`. Open that URL followed by `/ready` and expect `{"ready":true}`. The API root can return 404. In the logs look for `Production setup complete.` Setup runs once on a fresh database and cannot reset an existing administrator. For a previously initialized database, omit the bootstrap password and use the existing administrator. Never run the development seed on Atlas.

### 3. Deploy both React apps on Vercel

1. Go to [Vercel New Project](https://vercel.com/new) on **Hobby** and import this GitHub repository. Keep the **Root Directory** at the repository root (`./`). Select **Other** if asked for a framework. Keep build overrides off.
2. The API rewrite in [vercel.json](../vercel.json) points to `https://fresh-shope-backend.onrender.com`. The build uses that same address for Socket.IO. No Vercel variables are required. If you already set `VITE_SOCKET_URL`, use that exact origin without a trailing slash. Keep all passwords, the database URI and the signing secret on Render.
3. Choose **Deploy**. Copy the stable production domain with `https://` and no trailing slash, for example `https://your-project.vercel.app`. Use the production domain for sign-in. Preview domains are excluded.
4. [vercel.json](../vercel.json) runs `npm run build:vercel`, publishes `frontend/dist`, and [proxies](https://vercel.com/docs/routing/rewrites) `/api/*` to Render. Customer and staff sessions use separate first-party cookies on the Vercel site. Socket.IO connects directly to Render. Leave `VITE_API_URL`, `VITE_STOREFRONT_URL`, and `VITE_ADMIN_URL` unset. If the Render URL changes, change the origin in the first rewrite, keep the `/api/:path*` suffix, remove any old `VITE_SOCKET_URL` override and redeploy.

### 4. Connect the sites and check sign-in

1. In Render open **Environment**. Replace `https://setup.invalid` in `CLIENT_URL` with your exact Vercel production URL. After setup succeeds, remove `BOOTSTRAP_ADMIN_PASSWORD`. Save and redeploy. Leave `SINGLE_ORIGIN=true` and keep `STAFF_CLIENT_ORIGINS` and `CORS_ALLOWED_ORIGINS` unset.
2. Open the Vercel URL followed by `/api/v1/auth/portals`. The storefront value should be your Vercel URL. If you see the temporary address, check the Render deployment and environment.
3. Open `/login` on Vercel. Sign in as `admin@fresh.invalid` with the administrator password from step 2. You should reach `/staff/admin`. Reload and confirm the dashboard stays open. Add products and opening stock there. The initial catalog is empty. For a practice database only, set `PRACTICE_CATALOG_DATABASE` on Render to the exact database name (here `fresh_shope`) and redeploy. This one-time import adds missing banners and, only when there are no products, inventory batches or orders, loads 64 sample products, 32 additional packs and opening stock. It creates no sample accounts or orders. Remove the variable after successful setup.
4. Sign out. On the main storefront domain, choose **Create account** and test a display name, customer email and password (at least 10 characters). Check that the name appears after signing in again. There is no OTP or mailbox setup. Keep your password safe because there is no email reset. Only assign staff roles after checking the person's identity.
5. Keep payments, mail and Redis unset for practice. The store supports cash on delivery. If routing and geocoding services are unset, use manual address entry. Use only test data.

### Verification

For a local split-host check, start the development replica set on port 27018, run `npm run build -w backend`, set `VITE_SOCKET_URL=https://api.fresh.test:4463` for `npm run build:sites`, then run `node scripts/verify-split.mjs`. It uses local HTTPS, a temporary database, ports 4463 and 4464, OpenSSL and Playwright Chromium. Use `PLAYWRIGHT_CHANNEL=chrome` for installed Chrome. Clear the test URL and run `npm run build` before the regular browser suite. The separate `node scripts/verify-docker.mjs` check uses the local combined image and tests a database restore.

For a hosted check, set `CLIENT_URL` to the Vercel origin and `VITE_SOCKET_URL` to the Render origin. Set `VERIFY_EMAIL` and `VERIFY_PASSWORD` privately for a test administrator and run `node scripts/verify-cookies.mjs`. Remove those credentials afterwards. Check customer registration separately.

## Admin console verification

With MongoDB running, use `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` from the workspace root. Run `npm run e2e` after building. Set `PLAYWRIGHT_CHANNEL=chrome` if using installed Chrome. The browser fixture starts its own API, routing fixture and temporary database. Separate signed-in browser contexts exercise the customer, assigned courier and administrator. For staging, open an active test order on a physical courier phone and a separate customer device, grant foreground location access on the courier, confirm that the destination pin, road geometry and ETA update, and end the delivery to verify sharing stops. Check the admin map from a separate admin account. Use an actual configured Kathmandu OSRM endpoint during this staging test.

## Optional services

| Configuration | Function and validation |
| --- | --- |
| RAZORPAY_MODE, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET | Production defaults to off. Use test with rzp_test_ credentials on a separate staging database. Register HTTPS /api/v1/payments/webhook for payment.captured and payment.failed. Test checkout, signature rejection, webhook replay, expiry and refunds. The API supplies the public key. Keep secrets server-side. |
| RESEND_API_KEY and SMTP_FROM, or SMTP settings | Optional order notifications to previously verified addresses. Requires Redis. Leave disabled on Free. |
| REDIS_URL | BullMQ retry/backoff jobs, Socket.IO adapter, short-lived GPS records. Use persistent Redis with a no-eviction queue policy. |
| CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET | Optional provider for the legacy image-only endpoint. The admin product form stores photos in MongoDB and needs no image-provider credentials. Allow multipart requests up to 3 MiB through your reverse proxy. Chat images use private storage and authenticated retrieval. |
| FIREBASE_PROJECT_ID, GOOGLE_APPLICATION_CREDENTIALS | Firebase Admin sends optional notifications to registered tokens. The API accepts authenticated POST /push with a token. Set VITE_FIREBASE_CONFIG to the Firebase web configuration JSON and VITE_FIREBASE_VAPID_KEY to the public web-push key. Enable browser notifications from the Notifications page. |
| AI_API_KEY, AI_API_URL, AI_MODEL | OpenAI-compatible chat-completions endpoint for recipe suggestions. Secret stays on the server. Catalog and order queries use authorized application data. |
| STUN_URL, TURN_URL, TURN_SECRET | Configure a STUN endpoint and a coturn-compatible shared secret for expiring relay credentials. Test voice/video across different networks with HTTPS and browser permissions. |
| VITE_MAP_TILE_URL, MAP_TILE_ORIGIN, VITE_MAP_ATTRIBUTION, ROUTING_API_URL | Set MAP_TILE_ORIGIN on the API to the tile provider origin when overriding the default OpenStreetMap URL. Configure licensed tiles and an OSRM-compatible base URL. Set attribution appropriate to the tile provider. Routes need customer-supplied destination coordinates. Check provider quotas, privacy and service terms. |
| TAX_BPS, DELIVERY_PAY_PAISE | Configure tax basis points and the per-completed-delivery earnings estimate. |

The Razorpay webhook authenticates its raw body. Road routing sends longitude/latitude coordinates to the selected provider. [Razorpay webhook validation](https://razorpay.com/docs/webhooks/validate-test/) and [OSRM route API](https://project-osrm.org/docs/v5.24.0/api/).

## Operations and recovery

Monitor /ready, process restarts, transaction conflicts, queue failures, stale reservations, stale deliveries and failed provider calls. Logs intentionally omit request and message bodies. Enable managed database point-in-time backups. Perform restoration drills into a new database, verify order totals and allocation records, then switch the staging connection string. Back up deployment configuration through the hosting secret manager.

For schema migration, back up first, deploy backward-compatible readers, run a versioned idempotent data migration, validate row counts and indexes, then roll out writers. Roll back application images before retiring old fields. Reconcile gateway captures and outstanding refunds after outages or restoration. Release reservations through transactional application logic. Verify Redis and Socket.IO behavior across multiple instances before scaling.

Enable online payment in production only after confirming merchant activation, NPR acceptance and automatic capture with the provider. Use `RAZORPAY_MODE=live`, an `rzp_live_` key and separate live API and webhook secrets. The API requires production mode and matching credentials. Orders without a recorded gateway mode are treated as test orders. Never reuse a staging database for real orders. Before disabling the gateway, reconcile pending captures and refunds because off mode also rejects incoming webhooks. See [Razorpay checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) and [supported currencies](https://razorpay.com/docs/payments/international-payments/).

