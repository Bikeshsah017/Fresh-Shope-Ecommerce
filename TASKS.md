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
- [x] Seed eight departments, 64 base products, 32 additional pack-size SKUs, inventory batches, slots, store, coupon, banners and six role accounts.
- [x] Build responsive storefront, search, pack selection, comparison, recent products, wishlist, cart, address management and checkout.
- [x] Reserve FEFO inventory and delivery capacity transactionally. Deduplicate orders and retain immutable purchase snapshots.
- [x] Implement COD, labeled development simulation, Razorpay test checkout, raw webhook verification, payment history and invoice download.
- [x] Build staff workflows for catalog changes, inventory, manual assignment, packing, pickup, deliveries, reporting and refund decisions.
- [x] Implement foreground GPS, authorized tracking, labeled development samples, optional road routes and expiring delivery verification.
- [x] Implement persistent messages, private image attachments, notifications, call signaling, browser media, blocking and reporting.
- [x] Implement support tickets, assigned support conversations, scoped catalog/order assistant and optional AI recipe provider.
- [x] Add integration configuration, Redis-backed queue/adapters, Swagger, deployment manifests, CI, local tests and documentation.

## State machine fixes

### Accounts and sessions

- [x] Create missing development role accounts without replacing existing passwords.
- [x] Search accounts by name or exact email, paginate results and explicitly select a new role.
- [x] Reject stale, missing and self updates. Preserve active courier assignments and revoke sessions on role changes.
- [x] Keep customer-specific queries separate and recover from malformed guest baskets.
- [x] List staff and storefront endpoints separately in the API inventory.

### Catalog and inventory

- [x] Retain exact saved pack sizes and filter wishlist and offer results before pagination.

- [x] Let administrators restore archived products from the SKU editor.
- [x] Allow pack corrections and standalone listings. Reject circular and nested pack relationships.
- [x] Save an optional opening batch in the same transaction as the product and photo.
- [x] Use the selected store for catalog stock and validate stock against the delivery slot at checkout.
- [x] Allocate approved substitutes from the order's store.

### Orders and delivery

- [x] Refresh address choices after edits and wait for basket updates before requesting a checkout quote.
- [x] Roll back the order if the shopper's reviewed items or total differ from the server calculation.

- [x] Share order statuses, active delivery states and normal progression across the API and both interfaces.
- [x] Create one refund request for a paid cancellation or a late capture.
- [x] Protect mandatory refunds from rejection. Allow administrators to reopen an older rejected request on a pending-refund order.
- [x] Require courier acceptance before pickup.
- [x] Apply store and capacity limits to both manual and automatic assignments.
- [x] Return failed deliveries to dispatch with the original reservation or reschedule them within the same store.
- [x] Let the owning customer renew an expired or locked delivery code.

### Conversations

- [x] End calls when a participating socket disconnects and allow another call.
- [x] Let members remove their own conversation block.

## Local verification

On 28 December 2026, all 26 backend tests and 12 Chrome scenarios passed in isolated databases. The new checks cover stale checkout data, delayed basket writes, address updates, saved variants, damaged guest state, role changes and API route documentation. The Chrome tests simulate device media and GPS. Both UI builds warned about chunk size and Vite reported WebSocket disconnects while switching roles.

The API test suite exercises registration/login, refresh replay and origin rejection, CRUD permissions, inventory, ticket ownership, catalog filtering, coupons, concurrent reservations, duplicate-order prevention, cancellation, partner assignment, OTP verification, notifications, invoices, refunds, persisted history, authorized signaling, tracking, signed webhook deduplication and database-backed revenue. The restart test stops and starts the API and reads the same order.

On 27 December 2026, all 21 API and unit tests and 8 Chrome scenarios passed against isolated databases. Lint, TypeScript compilation and both production UI builds passed. The Chrome suite includes role routing, opening inventory, product uploads, archive restoration, pack corrections, checkout, courier acceptance, tracking, chat and two-way video using simulated location and test media. Vite logged a WebSocket disconnect during role switching. Both UI builds emitted chunk-size warnings.

## Staging verification still required

- [ ] Verify configured Razorpay test checkout, refund reconciliation and public webhook delivery using a merchant test account.
- [ ] Verify SMTP, Google, Cloudinary, Firebase, AI, OSRM and TURN against operator-selected services.
- [ ] Exercise Redis jobs, multi-instance fan-out and reconnects under load.
- [ ] Build and run the Docker images, deploy Vercel/Render staging, verify browser cookie policy, and restore a database backup.
- [ ] Test real cameras, microphones, mobile location permissions and connectivity across different networks.

## Remaining product scope

- [x] Check stock by delivery store and slot, enforce store eligibility and courier capacity, and allocate substitutes from the same store. Automatic assignment prioritizes workload and uses recent proximity to break ties.
- [ ] Full localization, referral attribution/redemption, advanced campaign scheduling and all requested category/store settings screens. Loyalty points and a referral identifier are available through the API.
- [x] Add delivered merchandise sales by category, top-selling products, operational order search and a unified active-delivery map with timestamped markers.
- [ ] Durable notification outbox/replay, distributed rate limiting and full data-retention administration.
- [ ] Expand automated coverage to all provider failure paths, every staff screen and sustained concurrent or cross-device operation.

Product variants, wishlists, payments, delivery assignments and order events use embedded or shared models where their lifecycle follows a parent record. The schema differs from the brief's one-collection-per-concept list. The OpenAPI inventory lists implemented routes; complete per-operation request/response schema coverage remains open.

