# Deployment and integration runbook

## Development

Run the README setup commands. Use either the native Windows replica set or Docker MongoDB on port 27018. Starting both on the same port fails. `docker compose up -d --build` runs the complete stack after `node scripts/setup.mjs`. Seed the container with `docker compose exec backend node dist/seed.js`. Generated account files are inside the backend container's `.local` directory. Mount a private volume if they need to survive replacement.

## Railway and MongoDB Atlas

The root [Dockerfile](../Dockerfile) builds the storefront, staff portal and Express API together. Run **one Railway service with one replica**. It serves both React apps on different hostnames and handles API and Socket.IO requests on either hostname. Login and staff cookie refresh use the storefront host. Use two HTTPS subdomains of the same domain to keep that cookie available in browsers that block third-party cookies.

1. Create an [Atlas replica set](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/) supporting transactions and change streams. Create a database user with read/write access to the application database. Use separate clusters or databases and credentials for staging and production. Copy the driver URI, URL-encode special characters in credentials and put the database name before the query string. Set up backups before connecting an existing store.
2. Create a Railway service from the GitHub repository. Leave the root directory at the repository root. Use [Dockerfile detection](https://docs.railway.com/builds/dockerfiles) and leave build and start overrides empty. Do not import the local Compose stack. The image starts from /market/backend and listens on the PORT Railway provides. Set the [HTTP health check](https://docs.railway.com/deployments/healthchecks) to /ready. Keep the service running for sockets, reservations and database change streams.
3. Add [both custom domains](https://docs.railway.com/networking/domains/working-with-domains) to this service and follow Railway's DNS instructions. Both should target the same application port. Use the exact lowercase HTTPS origins below with no paths or trailing slashes. The app returns 404 for pages requested on unconfigured hosts. Health checks work independently of the hostname.
4. Allow the service's outbound IP addresses in the Atlas project network access list. Railway provides [static outbound IPs](https://docs.railway.com/networking/static-outbound-ips) on Pro. Enable the feature, add the displayed IP to Atlas and redeploy. If egress changes, arrange stable egress or update the allowlist before deploying. The public website's DNS address is not the outbound address.
5. Set service variables in Railway, replacing every example. Keep credentials out of source control and browser settings.

| Railway variable | Value |
| --- | --- |
| NODE_ENV | production (image default) |
| MONGODB_URI | `mongodb+srv://USER:PASSWORD@cluster.example.net/fresh_shope?retryWrites=true&w=majority` |
| JWT_ACCESS_SECRET | A stable random secret of at least 32 characters. Generate one privately with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`. |
| CLIENT_URL | `https://shop.example.com` |
| STAFF_CLIENT_ORIGINS | `https://staff.example.com` |

Leave PORT, CORS_ALLOWED_ORIGINS, WEB_DIST, STAFF_DIST and the Vite API, socket and portal URL settings unset. The image uses same-origin API paths and automatically allows the two configured origins. The optional VITE_* settings for maps and Firebase are public Docker build arguments. Rebuild after changing them. Keep provider secrets in runtime variables. Redis is optional for one replica. Without it, queued order email and push jobs are disabled.

## First production start

1. Back up existing data before starting the API. New and imported prices default to NPR paisa. Only for a fully legacy INR catalog without the `kathmandu-npr-v1` marker, set `INITIAL_CATALOG_CURRENCY=INR` before the first startup. This multiplies existing product prices and coupon thresholds by 1.6 once. Remove the setting afterwards. For a mixed catalog, review and convert individual records separately. Already migrated databases retain their prices. Check any previous mispricing against a backup.
2. Leave SMTP settings and `RESEND_API_KEY` unset. Customers register and sign in with an email address and password. Addresses remain unverified, so confirm a person's identity before granting staff permissions. There is no OTP, verification link or password reset email for sign-in. Accounts that previously used only Google sign-in need a password before switching. Keep the administrator password in a password manager.
3. For a **new installation** set `BOOTSTRAP_DATABASE` to the database name from the URI and `BOOTSTRAP_ADMIN_PASSWORD` to a random password of 16–128 characters. The initial login name defaults to `admin@fresh.invalid` and needs no mailbox. You can override it with `BOOTSTRAP_ADMIN_EMAIL` before the first setup. Existing accounts are unchanged. Leave `BOOTSTRAP_CATALOG` unset for an empty catalog and add products from the staff dashboard. See [the example](catalog.example.json) for optional catalog imports.
4. Use a temporary Railway pre-deploy command `node dist/bootstrap.js` in the service with the variables from step 3. Remove the command and all BOOTSTRAP_* variables after success and redeploy. For an optional catalog, supply the file in the one-off environment. Local files and runtime volumes are unavailable to the pre-deploy command. The initial account and optional catalog are inserted in one transaction. Conflicts abort the insert. A completed setup cannot reset credentials or replenish stock. Make subsequent changes in the staff portal. Keep the development seed disabled in production.
5. Configure an OSRM-compatible `ROUTING_API_URL` and Photon-compatible `GEOCODING_API_URL` with Nepal coverage. Use HTTPS base URLs without query parameters. If required, set `ROUTING_TOKEN` and `GEOCODING_TOKEN` as server-side bearer tokens. Verify the dispatch point, address search, reverse lookup and road route with a staging order. Without providers the app keeps manual entry and omits road routes.

## Release verification

Run `node scripts/verify-docker.mjs` with Docker Compose, OpenSSL, npm dependencies and Playwright Chromium installed. Set `PLAYWRIGHT_CHANNEL=chrome` for installed Chrome and `OPENSSL` to override the binary. The script uses loopback ports 4463–4464, temporary TLS material, a unique Compose project, synthetic data and no hosted credentials. It builds the Railway image, checks readiness and two-field registration without email delivery, bootstraps the store, restores a MongoDB archive into a second database, compares indexes and records, and exercises login across two local HTTPS hostnames. The script removes its disposable stack at exit.

After deploying staging, set `CLIENT_URL`, a single `STAFF_CLIENT_ORIGINS`, `VERIFY_EMAIL` and `VERIFY_PASSWORD` in a private process environment. Run `node scripts/verify-cookies.mjs` with a staging admin. This tests the sign-in redirect, cookie flags, refresh on reload and logout using the actual certificates. Clear the test credentials afterwards. Repeat the customer flow in target browsers. The local archive test does not establish that a hosted snapshot is recoverable. Restore a staging snapshot into a separate cluster and reconcile orders, prices, allocations and indexes before launch.

## Admin console verification

With MongoDB running, use `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` from the workspace root. Run `npm run e2e` after building. Set `PLAYWRIGHT_CHANNEL=chrome` if using installed Chrome. The browser fixture starts its own API, routing fixture and temporary database. Separate signed-in browser contexts exercise the customer, assigned courier and administrator. For staging, open an active test order on a physical courier phone and a separate customer device, grant foreground location access on the courier, confirm that the destination pin, road geometry and ETA update, and end the delivery to verify sharing stops. Check the admin map from a separate admin account. Use an actual configured Kathmandu OSRM endpoint during this staging test.

## Optional services

| Configuration | Function and validation |
| --- | --- |
| RAZORPAY_MODE, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET | Production defaults to off. Use test with rzp_test_ credentials on a separate staging database. Register HTTPS /api/v1/payments/webhook for payment.captured and payment.failed. Test checkout, signature rejection, webhook replay, expiry and refunds. The API supplies the public key. Keep secrets server-side. |
| RESEND_API_KEY and SMTP_FROM, or SMTP settings | Optional order notifications to previously verified addresses. Requires Redis. [Railway limits SMTP](https://docs.railway.com/networking/outbound-networking) to Pro and above. |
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

