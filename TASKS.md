# Implementation plan

1. Initialize workspaces, shared contracts and replica-set infrastructure.
2. Implement identity, catalog, inventory and reproducible seed.
3. Build storefront, saved items, basket and checkout.
4. Implement fulfillment, payments and notifications.
5. Build staff workflows, tracking, messaging and calling.
6. Verify, document deployment and record acceptance gaps.

## Implementation checklist

- [x] Initialize npm workspaces, lockfile, TypeScript projects, environment setup and development replica set.
- [x] Add customer registration, hashed credentials, rotating sessions, recovery, verification and optional Google ID-token login.
- [x] Seed eight departments, 64 base products, 32 additional pack-size SKUs, inventory batches, slots, store, coupon, banners and five role accounts.
- [x] Build responsive storefront, search, pack selection, comparison, recent products, wishlist, cart, address management and checkout.
- [x] Reserve FEFO inventory and delivery capacity transactionally. Deduplicate orders and retain immutable purchase snapshots.
- [x] Implement COD, labeled development simulation, Razorpay test checkout, raw webhook verification, payment history and invoice download.
- [x] Build staff workflows for catalog changes, inventory, manual assignment, packing, pickup, deliveries, reporting and refund decisions.
- [x] Implement foreground GPS, authorized tracking, labeled development samples, optional road routes and expiring delivery verification.
- [x] Implement persistent messages, private image attachments, notifications, call signaling, browser media, blocking and reporting.
- [x] Implement support tickets, assigned support conversations, scoped catalog/order assistant and optional AI recipe provider.
- [x] Add integration configuration, Redis-backed queue/adapters, Swagger, deployment manifests, CI, local tests and documentation.

## Local verification

The API test suite exercises registration/login, refresh replay and origin rejection, CRUD permissions, inventory, ticket ownership, catalog filtering, coupons, concurrent reservations, duplicate-order prevention, cancellation, partner assignment, OTP verification, notifications, invoices, refunds, persisted history, authorized signaling, tracking, signed webhook deduplication and database-backed revenue. The restart test stops and starts the API and reads the same order.

The latest local run passed all 13 API/unit/integration tests and all 4 Playwright tests. The browser scenarios cover catalog photo decoding, password visibility, the supplied logo, the administrator fleet map and sales views, desktop/mobile storefront behavior, guest basket merge, COD checkout, two-account chat, a browser GPS sample and bidirectional WebRTC video with test devices. Lint, TypeScript checks, production builds and Docker Compose configuration validation passed. Build and test commands are in the README.

## Staging verification still required

- [ ] Verify configured Razorpay test checkout, refund reconciliation and public webhook delivery using a merchant test account.
- [ ] Verify SMTP, Google, Cloudinary, Firebase, AI, OSRM and TURN against operator-selected services.
- [ ] Exercise Redis jobs, multi-instance fan-out and reconnects under load.
- [ ] Build and run the Docker images, deploy Vercel/Render staging, verify browser cookie policy, and restore a database backup.
- [ ] Test real cameras, microphones, mobile location permissions and connectivity across different networks.

## Remaining product scope

- [ ] Multi-store checkout and distance-aware assignment. The current market supports manual and least-loaded-partner assignment, batch wastage reports and customer-approved equal-price replacements.
- [ ] Full localization, referral attribution/redemption, advanced campaign scheduling and all requested category/store settings screens. Loyalty points and a referral identifier are available through the API.
- [x] Add delivered merchandise sales by category, top-selling products, operational order search and a unified active-delivery map with timestamped markers.
- [ ] Durable notification outbox/replay, distributed rate limiting and full data-retention administration.
- [ ] Expand automated coverage to all provider failure paths, every staff screen and sustained concurrent or cross-device operation.

Product variants, wishlists, payments, delivery assignments and order events use embedded or shared models where their lifecycle follows a parent record. The schema differs from the brief's one-collection-per-concept list. The OpenAPI inventory lists implemented routes; complete per-operation request/response schema coverage remains open.

