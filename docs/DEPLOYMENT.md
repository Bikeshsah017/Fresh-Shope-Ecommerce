# Deployment and integration runbook

## Development

Run the README setup commands. Use either the native Windows replica set or Docker MongoDB on port 27018. Starting both on the same port fails. `docker compose up -d --build` runs the complete stack after `node scripts/setup.mjs`. Seed the container with `docker compose exec backend node dist/seed.js`. The setup command generates development account credentials in the ignored `backend/.env`; the seeder also records newly created accounts in the container's private `.local/accounts.txt`. Keep these private and use a clean database in production.

## Hosted staging and production

1. Provision an authenticated MongoDB Atlas replica set and a managed Redis instance with TLS and backups. Create a least-privileged database account and restrict network access.
2. Deploy the repository root with the Render blueprint. Use the backend Dockerfile, health path /ready and a persistent service that supports WebSocket upgrades.
3. Set NODE_ENV=production, MONGODB_URI, REDIS_URL, JWT_ACCESS_SECRET, CLIENT_URL (HTTPS) and CORS_ALLOWED_ORIGINS in the hosting secret store. Set SMTP before enabling hosted account registration. The development seed refuses production mode. Remove DEV_* credentials, use a separate clean production database, and import reviewed catalog/stock records. Provision the owner once from a trusted backend shell with ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD using `node dist/createAdmin.js` (or `npm run create-admin -w backend` after building). Remove the password from the environment afterward. Existing development MongoDB accounts are not removed by deleting environment variables.
4. Deploy the repository root to Vercel using vercel.json. Set VITE_API_URL to the API HTTPS origin plus /api/v1, and VITE_SOCKET_URL to the API HTTPS origin. Frontend environment settings are build-time values. Rebuild when they change.
5. Configure HTTPS and preferably same-site frontend and API custom domains. Check cookie refresh in the target browsers. Allow only the actual frontend origin. Behind a reverse proxy, set TRUST_PROXY_HOPS to the verified number of trusted reverse-proxy hops and ensure the edge sanitizes forwarded headers. Use a shared limiter before horizontal scaling.
6. Verify /health and /ready, place a staging COD order, assign and complete a delivery, and exercise customer/support conversations across two devices. Run the automated suites against isolated development databases, never production.

## Admin console verification

With MongoDB running, use `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` from the workspace root. Run `npm run e2e` after building. Set `PLAYWRIGHT_CHANNEL=chrome` if using installed Chrome. The browser fixture starts its own API, routing fixture and temporary database. Separate signed-in browser contexts exercise the customer, assigned courier and administrator. For staging, open an active test order on a physical courier phone and a separate customer device, grant foreground location access on the courier, confirm that the destination pin, road geometry and ETA update, and end the delivery to verify sharing stops. Check the admin map from a separate admin account. Use an actual configured Kathmandu OSRM endpoint during this staging test.

## Optional services

| Configuration | Function and validation |
| --- | --- |
| RAZORPAY_MODE, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET | Use test mode and rzp_test_ keys in staging. Live mode requires NODE_ENV=production, HTTPS CLIENT_URL, RAZORPAY_MODE=live, rzp_live_ keys, a live webhook secret and an eligible merchant account with NPR payment support and automatic capture. Register HTTPS /api/v1/payments/webhook for payment.captured and payment.failed. Failed attempts generate order-linked notifications and callers can retry while their reservation remains open. Match captured order, amount, currency and signature. Submit a sandbox payment and replay its webhook. Approved refunds use the refund record ID as a stable provider idempotency key and require provider-confirmed processing before settlement. [Razorpay refund API](https://razorpay.com/docs/api/refunds/create-normal/). Browser checkout receives the public key from the API. |
| SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM | Deliver registration/recovery links. Configure Redis for queued order mail and inspect delivery errors. |
| REDIS_URL | BullMQ retry/backoff jobs, Socket.IO adapter, short-lived GPS records. Use persistent Redis with a no-eviction queue policy. |
| CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET | Server-side product image upload. Chat images use private storage and authenticated retrieval. |
| FIREBASE_PROJECT_ID, GOOGLE_APPLICATION_CREDENTIALS | Firebase Admin sends optional notifications to registered tokens. The API accepts authenticated POST /push with a token. Set VITE_FIREBASE_CONFIG to the Firebase web configuration JSON and VITE_FIREBASE_VAPID_KEY to the public web-push key. Enable browser notifications from the Notifications page. |
| GOOGLE_CLIENT_ID, VITE_GOOGLE_CLIENT_ID | Use the same OAuth web client ID and register the frontend origin. The API validates a Google ID token and verified email. Existing password accounts keep their original sign-in method. |
| AI_API_KEY, AI_API_URL, AI_MODEL | OpenAI-compatible chat-completions endpoint for recipe suggestions. Secret stays on the server. Catalog and order queries use authorized application data. |
| STUN_URL, TURN_URL, TURN_SECRET | Configure a STUN endpoint and a coturn-compatible shared secret for expiring relay credentials. Test voice/video across different networks with HTTPS and browser permissions. |
| VITE_MAP_TILE_URL, MAP_TILE_ORIGIN, VITE_MAP_ATTRIBUTION, ROUTING_API_URL | Set MAP_TILE_ORIGIN on the API to the tile provider origin when overriding the default OpenStreetMap URL. Configure licensed tiles and an OSRM-compatible base URL. Set attribution appropriate to the tile provider. Routes need customer-supplied destination coordinates. Check provider quotas, privacy and service terms. |
| TAX_BPS, DELIVERY_PAY_PAISE | Configure tax basis points and the per-completed-delivery earnings estimate. |

The Razorpay webhook authenticates its raw body. Road routing sends longitude/latitude coordinates to the selected provider. [Razorpay webhook validation](https://razorpay.com/docs/webhooks/validate-test/) and [OSRM route API](https://project-osrm.org/docs/v5.24.0/api/).

## Operations and recovery

Monitor /ready, process restarts, transaction conflicts, queue failures, stale reservations, stale deliveries and failed provider calls. Logs intentionally omit request and message bodies. Enable managed database point-in-time backups. Perform restoration drills into a new database, verify order totals and allocation records, then switch the staging connection string. Back up deployment configuration through the hosting secret manager.

For schema migration, back up first, deploy backward-compatible readers, run a versioned idempotent data migration, validate row counts and indexes, then roll out writers. Roll back application images before retiring old fields. Reconcile gateway captures and outstanding refunds after outages or restoration. Release reservations through transactional application logic. Verify Redis and Socket.IO behavior across multiple instances before scaling.

Live merchant processing is opt-in and must not be enabled until the owner has verified merchant eligibility, sandbox integration, production credentials, currency, capture, refund reconciliation and webhooks. No live provider transactions are exercised by CI. Hosted deployment, credentialed providers, backup restoration and physical-device GPS/TURN checks require staging verification.

