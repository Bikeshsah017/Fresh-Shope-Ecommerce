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

The setup script creates a random JWT signing secret in an ignored environment file. It preserves existing configuration. Backend settings are read relative to the backend workspace. Frontend defaults need no environment file for local development.

## Accounts and seed

Register a customer through the storefront. Registration, recovery and verification links use SMTP when configured. Development writes unsent account links to `backend/.local/mail/`. Seeded accounts have verified email addresses.

The development seed writes a random password per new account to **`backend/.local/accounts.txt`**. Use the customer, admin, warehouse, delivery or support email with its corresponding password. Staff sign-in opens the operations dashboard. Account credentials are local files and must stay private. Re-running the seed preserves existing passwords, orders and stock adjustments. It adds missing catalog entries and upcoming slots. The development seed includes one clearly identified sample purchase and review. Test fixtures omit this purchase.

A sample checkout can use postcode **3060801** (Kathmandu ward 1) and coupon **FRESH10** for 10% off a basket of at least NPR 480. Delivery is NPR 46.40 below NPR 798.40 and free at or above NPR 798.40. Prices and totals are computed in paisa. Set `TAX_BPS` for a configurable tax in basis points.

## Workflows

| Portal | Available workflows |
| --- | --- |
| Customer | Search, category browsing, product detail and pack selection, comparison, recent products, wishlist, guest basket merging, addresses, checkout, order history, invoices, cancellations, return requests, notifications, loyalty balance and support |
| Administrator | Sales by category and SKU, active delivery map, order search, manual or workload-based assignment, stock adjustments, product and banner editing, role changes, coupons, review moderation, refunds, forecasts and CSV reports |
| Warehouse | Prepare and pack orders, request customer approval for equal-price replacements, adjust stock, record batch wastage, monitor deliveries and inspect low-stock and expiry counts |
| Delivery | Set availability, accept or reject assignments, collect orders, share foreground GPS, contact the customer and confirm delivery using a time-limited code |
| Support | Claim tickets, set priority through the API, add internal notes, chat, call and resolve cases |

Product and stock changes reach the API before persistence. Ordering reserves eligible batches and slot capacity in a single transaction. Customer and operational dashboards read the same order records. Payment options include COD, an explicitly labeled development simulation and configurable Razorpay test checkout.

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
```

Run these commands with the local replica set available and the backend environment initialized. Browser tests use compiled frontend and backend output. On a machine with Chrome installed, set `PLAYWRIGHT_CHANNEL=chrome` to use it. The API suite creates a uniquely named temporary database and verifies concurrent purchases, idempotency, refresh replay rejection, resource access, delivery verification, notifications, payment signatures, socket membership, restart persistence and financial arithmetic. Playwright uses independent accounts, test media devices and a browser-provided location.

Consult [TASKS.md](TASKS.md) for verified scope and acceptance gaps. External provider delivery, cloud deployment, physical GPS, TURN traversal and disaster recovery require configured staging infrastructure. See [system design](docs/SYSTEM_DESIGN.md) for operational limits.

