# Fresh-Shope-Ecommerce

**Freshness Delivered to Your Doorstep.**

Fresh Shope is a grocery marketplace with a React storefront, an Express API, persistent MongoDB inventory and dedicated customer, administrator, warehouse, delivery and support workflows. The local market uses NPR, Kathmandu Valley delivery postcodes and scheduled delivery slots. The default seed contains 64 grocery lines across eight departments and 32 additional pack-size SKUs. Every seeded product has its own locally bundled generated grocery photo. Alternate pack sizes share the corresponding product photo.

## Deploy for practice on Render, Vercel and MongoDB Atlas

Follow the [four deployment steps](docs/DEPLOYMENT.md#free-practice-deployment). Render Free runs the API and Socket.IO. Vercel Hobby hosts the shop at `/` and staff at `/staff` in one project. Both use `/login` with email and password. Keep all database and login secrets on Render. Use test data only.

## Run locally

Use Node 24.12 or newer, npm, and MongoDB configured as a replica set. Docker Compose can run MongoDB and Redis.

```sh
cd fresh-shope
npm ci
node scripts/setup.mjs
docker compose up -d --wait mongo redis
npm run seed
npm run dev
```

On Windows with MongoDB installed and `mongod` on PATH, replace the Docker command with `.\scripts\local-mongo.ps1`. This creates a loopback-only single-node replica set on port 27018. Development can run without Redis. Set `REDIS_URL=redis://127.0.0.1:6379` in `backend/.env` to enable queued notifications and Socket.IO fan-out.

Customers shop at **http://127.0.0.1:5173**. Everyone signs in at **http://127.0.0.1:5173/login**. Public sign-up creates customers. Administrators go to the administration dashboard, and warehouse, dispatch, support and delivery accounts go to their assigned operations dashboard on port 5174. The API listens on port 4000. The Vite server proxies API and Socket.IO traffic. Use the same hostname throughout a session.

The setup script creates a random JWT signing secret in an ignored environment file. It preserves existing configuration. Backend settings are read relative to the backend workspace. Frontend defaults need no environment file for local development.

## Sign-in and account roles

Use `/login` to sign in or select **Create account** on that page. Registration always creates a customer. The API reads the role from the saved account. Administrators manage staff permissions in **Settings**.

Editing `backend/.local/accounts.txt` has no effect on sign-in. It only records initial development credentials. To add another administrator, register the new account and sign out. Sign in as an existing administrator, open **Settings → Staff permissions**, search by name or exact email, select the account, choose **admin** under **New role**, and click **Update role**. An actual role change signs the affected user out on all devices. Finish or reassign active deliveries before changing a courier’s role. Sign in again with the new account to open the admin dashboard.

| Account | Destination after sign-in | Access |
| --- | --- | --- |
| Administrator | Admin dashboard | Store-wide management, staff roles, customer records and audited contact access |
| Warehouse | Warehouse dashboard | Packing, inventory and fulfilment |
| Dispatch | Delivery management | Assignment, reassignment and active deliveries |
| Support | Support dashboard | Tickets and assigned conversations |
| Delivery partner | Courier dashboard | Assigned orders, delivery updates and active-order GPS |
| Customer | Storefront | Shopping, checkout and their own orders and tracking |

## Administration

The `admin/` workspace builds to `admin/dist` independently of the storefront in `frontend/dist`. Both use the existing API and MongoDB records. Administrators manage orders, customers, catalogue, stock, staff, delivery partners, payments, refunds, support, analytics and audit history. Warehouse, support, dispatch and courier accounts open their role-specific dashboard. Customers use the storefront to shop, check out and track their own orders. Running `npm run dev` starts all three services. Use `npm run dev -w admin` or `npm run dev -w frontend` to start one UI alongside an existing API.

### Add a product with a photo

In the staff portal, open **Products** and choose **Add product**. Select a JPEG, PNG or WebP photo up to 2 MB and check its preview. Enter the product name, a unique SKU, category, description, pack unit and selling price. The name supplies an editable URL slug. Choose **Standalone product** for a new listing or select the corresponding base product for a different pack size. To sell immediately, select **Add opening stock** and enter the store, quantity, batch code and future expiry before choosing **Create product**. Without an opening batch, the item appears as sold out until stock is added in **Inventory**.

To replace a photo, choose **Edit an existing SKU**, select the product, choose its new photo and select **Save product changes**. Editing other details retains the current photo. To make a pack searchable on its own, change **Pack variant of** to **Standalone product** and save. To restore an archived listing, open **Archived products**, select its SKU, check the pack relationship and choose **Restore product**.


Open **http://127.0.0.1:5174** with an administrator account. On a seeded development installation, find the generated login in the backend's private `.local/accounts.txt` file. Open **Orders** to search for an order, review items and contacts, assign a courier or download an invoice. Open **Live Deliveries** to inspect an active assignment. The order map shows the last accepted courier position and marks stale updates. **Settings** manages staff roles and shows integration availability. The API contracts are in [API documentation](docs/API_DOCUMENTATION.md), and hosting instructions are in the [deployment runbook](docs/DEPLOYMENT.md).

## GPS addresses and live deliveries

Select **Delivering to** in the header to choose a saved address, enter a street and postcode, place or drag a pin, or request a single GPS fix. Confirm saves the address and selects it at checkout. Entering a street address alone works without a map pin or location permission. With a confirmed pin the picker finds the nearest store covering the postcode. Checkout reserves the selected store's slot and inventory. Kathmandu Valley Market automatically maintains the next seven days of 9 AM–noon delivery windows in Nepal time. Each new window starts with 40 places. Refreshing the calendar preserves existing bookings and sold-out windows. Configure its pickup point for the actual dispatch site before going live.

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

For local simulation, start the staff portal, open the assigned courier order, expand **Development GPS simulation**, choose speed and start. Pause, resume or reset from there. Without routing, the simulator uses an explicitly simulated sample path. Simulation controls are excluded from production builds and production servers reject simulated samples.

If GPS is denied, check browser site permissions or use manual address entry. When updates stop, check the courier’s active assignment, foreground browser, connection and last update time. Locked phones and suspended tabs can stop browser GPS; reliable background collection may require a native courier app. For missing streets or ETA, check provider coverage, credentials, tile attribution, map origin and destination pin. The app does not invent a road route when its provider is unavailable.

### Verification

The GPS integration passed lint, TypeScript checks, the production build, 14 backend tests and six Chromium browser tests. The suite uses isolated databases and separate customer, administrator and courier sessions. Coverage includes order-scoped access denial, duplicate and out-of-order GPS samples, fresh socket subscription after reconnection, movement visible to the buyer and admin, and termination on delivery failure. At phone width it verifies one-time GPS detection, address persistence and manual entry after permission denial. Routing and address lookups use isolated provider fixtures; GPS coordinates come from Chromium's device emulation.

The customer and courier dashboards use React Leaflet for the tracking map and authenticated Socket.IO for order-specific updates. For a separate OSRM smoke check, the public demonstration server returned an 882.3 m driving route with 45 geometry points between the synthetic Kathmandu test coordinates. Production routing uses the configured backend endpoint.

Field acceptance still requires real courier phones over HTTPS, a real dispatch location, deployed geocoding and road-routing services with Nepal coverage, and a drive test for accuracy, network handoff and background suspension. Redis-backed multi-instance behavior also requires testing with the deployment's Redis configuration.

## Accounts and seed

Register a customer through the storefront with an email address and password. Signup signs the customer in immediately. Customers can enter a display name or use the part of their email before @. Change it under My account. The address is an unverified login identifier. No verification or reset links are generated. Save your password securely. On new production installations the initial administrator can sign in as `admin@fresh.invalid` with the chosen bootstrap password. Development accounts use the credentials below.

The development seed creates missing admin, warehouse, dispatch, support, delivery and customer accounts. It writes a random password per new account to **`backend/.local/accounts.txt`**. Use the generated email and password for the desired role on the main sign-in page. Account credentials are local files and must stay private. Re-running the seed preserves existing passwords, orders and stock adjustments. It adds missing catalog entries and upcoming slots. The development seed includes one clearly identified sample purchase and review. Test fixtures omit this purchase.

A sample checkout can use postcode **3060801** (Kathmandu ward 1) and coupon **FRESH10** for 10% off a basket of at least NPR 480. Delivery is NPR 46.40 below NPR 798.40 and free at or above NPR 798.40. Prices and totals are computed in paisa. Set `TAX_BPS` for a configurable tax in basis points.

## Workflows

| Portal | Available workflows |
| --- | --- |
| Customer | Search, category browsing, product detail and pack selection, comparison, recent products, wishlist, guest basket merging, addresses, checkout, order history, invoices, cancellations, return requests, notifications, loyalty balance and support |
| Administrator | Sales by category and SKU, active delivery map, order search, manual or workload-based assignment, stock adjustments, product and banner editing, role changes, coupons, review moderation, refunds, forecasts and CSV reports |
| Warehouse | Prepare and pack orders, request customer approval for equal-price replacements, adjust stock, record batch wastage, monitor deliveries and inspect low-stock and expiry counts |
| Delivery | Set availability, accept or reject assignments, collect orders, share foreground GPS, contact the customer and confirm delivery using a time-limited code |
| Support | Claim tickets, set priority through the API, add internal notes, chat, call and resolve cases |

Product and stock changes reach the API before persistence. Ordering reserves eligible batches and slot capacity in a single transaction. Customer and operational dashboards read the same order records. Production defaults to cash on delivery. See the [deployment runbook](docs/DEPLOYMENT.md) for initial setup, email, Razorpay modes and release checks.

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
admin/               Administration, dispatch and fulfilment dashboards
frontend/            Vite, React, TypeScript, UI, local images and PWA shell
backend/src/         Identity, catalog, orders, management, support, workers and sockets
backend/tests/       Pricing, HTTP integration, transaction and real-time tests
shared/              Frontend/backend domain contracts
tests/browser/       Playwright checkout, layout, chat, GPS and media tests
scripts/             Environment setup, replica-set setup and isolated browser fixtures
docs/                System design, API reference and deployment runbook
.github/workflows/   CI checks
Dockerfile           Combined image for local Docker checks
backend/Dockerfile   API-only image for Render Free
render.yaml          Render web service and private settings
vercel.json          Public site build and routing
docker-compose.yml   Local replica set, Redis and application
TASKS.md             Acceptance status and remaining work
```

## API and integrations

Open **http://localhost:4000/api/docs** for Swagger UI and **/api/v1/openapi.json** for the generated route inventory. See [API documentation](docs/API_DOCUMENTATION.md) for request examples, responses and real-time events.

Copy the settings you need from the example environment files in backend, frontend and admin. The admin Integrations tab reports configuration availability. Provider configuration and verification steps are in the [deployment runbook](docs/DEPLOYMENT.md).

## Verification

```sh
npm run lint
npm run typecheck
npm run build
npm test
npx playwright install chromium
npm run e2e
```

Run these commands with the local replica set available and the backend environment initialized. Browser tests use compiled frontend and backend output. On a machine with Chrome installed, set `PLAYWRIGHT_CHANNEL=chrome` to use it. The API suite creates a uniquely named temporary database and verifies concurrent purchases, idempotency, refresh replay rejection, resource access, delivery verification, notifications, payment signatures, socket membership, restart persistence and financial arithmetic. Playwright uses independent accounts, test media devices and a browser-provided location.

Consult [TASKS.md](TASKS.md) for verified scope and acceptance gaps. External provider delivery, cloud deployment, physical GPS, TURN traversal and disaster recovery require configured staging infrastructure. See [system design](docs/SYSTEM_DESIGN.md) for operational limits.

