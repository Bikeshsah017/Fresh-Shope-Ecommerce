# Fresh-Shope-Ecommerce

**Freshness Delivered to Your Doorstep.**

Fresh Shope is a grocery marketplace with a React storefront, an Express API, persistent MongoDB inventory and dedicated customer, administrator, warehouse, delivery and support workflows. The local market uses NPR, Kathmandu Valley delivery postcodes and scheduled delivery slots. The default seed contains 64 grocery lines across eight departments and 32 additional pack-size SKUs. Every seeded product has its own locally bundled generated grocery photo. Alternate pack sizes share the corresponding product photo.

## Run locally

Use Node 24.12 or newer, npm, and MongoDB configured as a replica set. The development checks also ran on Windows with Node 22.13.1. A transitive Firebase dependency declares Node 24.12 as its minimum. Docker Compose can run MongoDB and Redis.

```sh
cd fresh-shope
npm ci
node scripts/setup.mjs
docker compose up -d --wait mongo redis
npm run seed
npm run dev
```

On Windows with MongoDB installed and `mongod` on PATH, replace the Docker command with `.\scripts\local-mongo.ps1`. This creates a loopback-only single-node replica set on port 27018. Development can run without Redis. Set `REDIS_URL=redis://127.0.0.1:6379` in `backend/.env` to enable queued notifications and Socket.IO fan-out.

Open **http://localhost:5173**. The API listens on port 4000. The Vite server proxies API and Socket.IO traffic. Use the same hostname throughout a session.

The setup script creates a random JWT signing secret and unique random passwords for six development roles in the private, ignored `backend/.env` file (mode 0600 on POSIX). It preserves existing values. Backend settings are read relative to the backend workspace. Frontend defaults need no environment file for local development.

## Administration

Open **http://127.0.0.1:5173/login** with an administrator account; the shared sign-in page automatically opens the admin dashboard. On a seeded development installation, find the generated login in the backend's private `.env` file under `DEV_ADMIN_EMAIL` and `DEV_ADMIN_PASSWORD`. Open **Orders** to search for an order, review items and contacts, assign a courier or download an invoice. Open **Live Deliveries** to inspect an active assignment. The order map shows the last accepted courier position and marks stale updates. **Settings** manages staff roles and shows integration availability. The API contracts are in [API documentation](docs/API_DOCUMENTATION.md), and hosting instructions are in the [deployment runbook](docs/DEPLOYMENT.md).

## GPS addresses and live deliveries

Select **Delivering to** in the header to choose a saved address, enter a street and postcode, place or drag a pin, or request a single GPS fix. Confirm saves the address and selects it at checkout. Entering a street address alone works without a map pin or location permission. With a confirmed pin the picker finds the nearest store covering the postcode. Checkout reserves the selected store's slot and inventory. The local seed contains Kathmandu Valley Market. Configure its pickup point for the actual dispatch site before going live.

A courier signs in, goes online, accepts an assignment and opens the order. **Share GPS for this delivery** uses foreground browser geolocation. New device fixes are sent at approximately five-second intervals. The buyer opens **Track order**. Administrators open **Admin panel → Live Deliveries** to filter the fleet, inspect routes, reassign an order before pickup or record an issue. Manual assignment remains available. Auto-assignment considers online couriers serving the store, available capacity and current workload. Recent GPS from an existing active delivery breaks workload ties by pickup distance. The order timeline and delivery code remain authoritative for completion. A proximity indication does not complete an order.

Configure the following in the existing environment files, then restart the backend and rebuild the frontend for deployment.

| Setting | Use |
| --- | --- |
| `GEOCODING_API_URL`, `GEOCODING_TOKEN` | A self-hosted or licensed Photon-compatible service allowing autocomplete and reverse lookup in Nepal, with an optional server-side bearer token. |
| `ROUTING_API_URL`, `ROUTING_TOKEN` | OSRM-compatible server with a driving graph covering Kathmandu Valley, with an optional server-side bearer token. Road ETA, turns and distance require a destination pin. |
| `ARRIVAL_RADIUS_METERS` | Default 75. The recent position and its accuracy radius must fit inside the destination geofence to indicate proximity. |
| `VITE_MAP_TILE_URL`, `VITE_MAP_ATTRIBUTION`, `MAP_TILE_ORIGIN` | Licensed Leaflet-compatible tile URL, required attribution and matching API image-policy origin. Client-side tile settings are public. |
| `VITE_SOCKET_URL`, `CORS_ALLOWED_ORIGINS`, `REDIS_URL` | Same-origin sockets by default. Set allowed frontend origins explicitly. Redis enables the existing cross-instance adapter and 90-second latest-position cache. |

Serve the deployed app and API over HTTPS and proxy Socket.IO polling and WebSocket upgrades. Loopback HTTP is suitable for local testing. MongoDB must be a replica set for transactions and change streams. Mongoose initializes address and latest-position 2dsphere indexes, a unique order/partner/timestamp history index and 24-hour TTL indexes. TTL cleanup is asynchronous. Address coordinates and customer-confirmed order destinations use longitude first.

For local simulation, start the development frontend, open the assigned courier order, expand **Development GPS simulation**, choose speed and start. Pause, resume or reset from there. Without routing, the simulator uses an explicitly simulated sample path. Simulation controls are excluded from production builds and production servers reject simulated samples.

If GPS is denied, check browser site permissions or use manual address entry. When updates stop, check the courier’s active assignment, foreground browser, connection and last update time. Locked phones and suspended tabs can stop browser GPS; reliable background collection may require a native courier app. For missing streets or ETA, check provider coverage, credentials, tile attribution, map origin and destination pin. The app does not invent a road route when its provider is unavailable.

### Verification

The GPS integration passed lint, TypeScript checks, the production build, 14 backend tests and six Chromium browser tests. The suite uses isolated databases and separate customer, administrator and courier sessions. Coverage includes order-scoped access denial, duplicate and out-of-order GPS samples, fresh socket subscription after reconnection, movement visible to the buyer and admin, and termination on delivery failure. At phone width it verifies one-time GPS detection, address persistence and manual entry after permission denial. Routing and address lookups use isolated provider fixtures; GPS coordinates come from Chromium's device emulation.

The customer and courier dashboards use React Leaflet for the tracking map and authenticated Socket.IO for order-specific updates. For a separate OSRM smoke check, the public demonstration server returned an 882.3 m driving route with 45 geometry points between the synthetic Kathmandu test coordinates. Production routing uses the configured backend endpoint.

Field acceptance still requires real courier phones over HTTPS, a real dispatch location, deployed geocoding and road-routing services with Nepal coverage, and a drive test for accuracy, network handoff and background suspension. Redis-backed multi-instance behavior also requires testing with the deployment's Redis configuration.

## Accounts and seed

Register a customer through the storefront. Registration, recovery and verification links use SMTP when configured. Development writes unsent account links to `backend/.local/mail/`. Seeded accounts have verified email addresses. Customers must verify their address before checkout; resend the link from My account if delivery fails.

Run `node scripts/setup.mjs` then `npm run seed`. Development account credentials live in **`backend/.env`** under `DEV_ADMIN_*`, `DEV_WAREHOUSE_*`, `DEV_DISPATCH_*`, `DEV_DELIVERY_*`, `DEV_SUPPORT_*` and `DEV_CUSTOMER_*`. Each has an EMAIL and PASSWORD setting. The seed uses these only for newly created accounts, and writes newly created credentials to the private `.local/accounts.txt` as well. All roles use the same sign-in page. Customers open the storefront (or their requested customer page), administrators open the admin panel, and other staff open the operations dashboard. Account credentials are local files and must stay private. Re-running the seed preserves existing passwords, orders and stock adjustments. Changing or removing an environment password does not change/delete the stored MongoDB account. Before production, remove all `DEV_*` variables and the local accounts file, use a separate clean production database, and create the owner with `npm run create-admin -w backend`. If a development database was accidentally reused, explicitly remove or revoke demo accounts before exposing it. Production refuses to run the dev seed and setup. In development the seed adds missing catalog entries and upcoming slots. The development seed includes one clearly identified sample purchase and review. Test fixtures omit this purchase.

A sample checkout can use postcode **3060801** (Kathmandu ward 1) and coupon **FRESH10** for 10% off a basket of at least NPR 480. Delivery is NPR 46.40 below NPR 798.40 and free at or above NPR 798.40. Prices and totals are computed in paisa. Set `TAX_BPS` for a configurable tax in basis points.

## Workflows

| Portal | Available workflows |
| --- | --- |
| Customer | Search, category browsing, product detail and pack selection, comparison, recent products, wishlist, guest basket merging, addresses, checkout, order history, invoices, cancellations, return requests, notifications, loyalty balance and support |
| Administrator | Sales by category and SKU, active delivery map, order search, manual or workload-based assignment, stock adjustments, product and banner editing, role changes, coupons, review moderation, refunds, forecasts and CSV reports |
| Warehouse | Prepare and pack orders, request customer approval for equal-price replacements, adjust stock, record batch wastage, monitor deliveries and inspect low-stock and expiry counts |
| Delivery | Set availability, accept or reject assignments, collect orders, share foreground GPS, contact the customer and confirm delivery using a time-limited code |
| Support | Claim tickets, set priority through the API, add internal notes, chat, call and resolve cases |

Product and stock changes reach the API before persistence. Ordering reserves eligible batches and slot capacity in a single transaction. Customer and operational dashboards read the same order records. Payment options include COD, an explicitly labeled development simulation and configurable Razorpay test or live checkout.

## Architecture

```mermaid
flowchart LR
  UI[React storefront and role portals] -->|HTTPS| API[Express domain modules]
  UI <-->|Socket.IO| RT[Authenticated real-time events]
  API --> DB[(MongoDB replica set)]
  RT --> DB
  DB -->|Notification change stream| RT
  RT <--> Redis[(Optional Redis)]
  Redis --> Workers[BullMQ workers]
  Workers --> Providers[SMTP and Firebase]
  UI <-->|WebRTC media| Peer[Authorized peer]
```

## Project layout

```text
frontend/            Vite, React, TypeScript, UI, local images and PWA shell
backend/src/         Identity, catalog, orders, management, support, workers and sockets
backend/tests/       Pricing, HTTP integration, transaction and real-time tests
shared/              Frontend/backend domain contracts
tests/browser/       Playwright checkout, layout, chat, GPS and media tests
scripts/             Environment setup, replica-set setup and isolated browser fixtures
docs/                System design, API reference and deployment runbook
.github/workflows/   CI checks
docker-compose.yml   Local database, Redis, API and frontend
render.yaml          Persistent API service
vercel.json          Frontend build and SPA routes
TASKS.md             Acceptance status and remaining work
```

## API and integrations

Open **http://localhost:4000/api/docs** for Swagger UI and **/api/v1/openapi.json** for the generated route inventory. See [API documentation](docs/API_DOCUMENTATION.md) for request examples, responses and real-time events.

Copy only the settings you need from `backend/.env.example` and `frontend/.env.example`. The admin Integrations tab reports configuration availability. Provider configuration and verification steps are in the [deployment runbook](docs/DEPLOYMENT.md).

## Verification

```sh
npm run lint
npm run typecheck
npm run build
npm test
npx playwright install chromium
npm run e2e
node --test tests/login-destination.test.ts
```

Run these commands with the local replica set available and the backend environment initialized. Browser tests use compiled frontend and backend output. On a machine with Chrome installed, set `PLAYWRIGHT_CHANNEL=chrome` to use it. The API suite creates a uniquely named temporary database and verifies concurrent purchases, idempotency, refresh replay rejection, resource access, delivery verification, notifications, payment signatures, socket membership, restart persistence and financial arithmetic. Playwright uses independent accounts, test media devices and a browser-provided location.

Consult [TASKS.md](TASKS.md) for verified scope and acceptance gaps. External provider delivery, cloud deployment, physical GPS, TURN traversal and disaster recovery require configured staging infrastructure. See [system design](docs/SYSTEM_DESIGN.md) for operational limits.


### Owner-controlled production integrations

No provider account, secret or shared administrator password is included. Set the following in the backend's private environment (never commit a real `.env`):

- **Administrator:** build the backend, then set `ADMIN_EMAIL`, `ADMIN_NAME`, and `ADMIN_PASSWORD` (12+ characters) temporarily and run `npm run create-admin -w backend` from a trusted shell. The command creates a new verified administrator, refuses existing email addresses, and does not reset or elevate existing accounts. Remove the password environment variable afterwards. Both administrator and customer use the same login page.
- **Google:** create a Google Identity Services Web OAuth client, authorize the deployed frontend origin, and set its public client ID as both backend `GOOGLE_CLIENT_ID` and frontend `VITE_GOOGLE_CLIENT_ID`. Rebuild the frontend. Existing email/password accounts are not silently linked to Google accounts.
- **SMTP:** set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and authorized sender `SMTP_FROM`. Production requires TLS and has connection timeouts; use your provider's SMTP credentials/app password, not your personal account password. Set `CLIENT_URL` to the public HTTPS storefront so verification/reset links are correct.
- **Razorpay:** use `RAZORPAY_MODE=test` with test keys for staging. For real payments, the owner must activate an eligible Razorpay merchant account, confirm it supports the shop's **NPR** currency and jurisdiction, configure automatic capture, and set `RAZORPAY_MODE=live`, `RAZORPAY_KEY_ID=rzp_live_...`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` on the production backend. Live mode requires `NODE_ENV=production` and an HTTPS `CLIENT_URL`. Configure the webhook at `https://<api-host>/api/v1/payments/webhook` with payment.captured and payment.failed. Run a provider sandbox test and complete the merchant go-live checklist before accepting real money. Keep separate staging/production databases and secrets; legacy payment orders are treated as test orders. No real card details or secret keys are collected by this application. COD remains available without Razorpay.
- **Reverse proxy:** set `TRUST_PROXY_HOPS` to the verified number of trusted hops only, and ensure the edge sanitizes forwarded headers. The Docker nginx path sets one hop. Do not expose the backend directly when trusting a proxy. Rate limiting is in-memory per backend instance; use a shared limiter before scaling horizontally.

The private backend environment carries SMTP/Razorpay secrets; only public Google client IDs are built into the storefront. Production provider credentials and merchant eligibility must be verified by the owner.
