# System design

## Runtime and trust boundaries

One Node process hosts Express, Socket.IO and optional notification workers. The browser keeps its access token in memory. An HttpOnly cookie carries the opaque seven-day refresh credential, and the database stores its SHA-256 digest. JWTs expire after fifteen minutes. Refresh replaces the credential, preserves the session family and invalidates the old refresh digest. API and socket authorization check the user and session family. Logout removes the session. Registration and login use email and password. Registration also accepts an optional display name. No verification or reset messages are sent. Passwords use Argon2id. Public registration always creates customer accounts.

The API restricts origins, requires an application header for mutations and checks the origin on cookie-authenticated writes. Production cookies use Secure and SameSite=None. Rate limits cover account flows and uploads. Password hashes, OTP material and push tokens are excluded from normal model selections. Operational logging emits status and error class without request or message bodies.

## Storage and relationships

Users own addresses, carts, orders and tickets. Carts contain product identifiers and integer pack counts. Saved items are embedded in the cart. Categories are catalog values. Alternative pack sizes are sellable product records linked by parent product ID. Batches reference the sellable SKU, store, expiry and available integer units. A compound index identifies a product/store/batch. Orders retain product names, prices, pack units, allocated batches, fees, discounts, taxes, address and slot label. The embedded timeline records actor and time. Database uniqueness on customer plus idempotency key prevents duplicate order creation.

Orders embed delivery assignment, payment state and verification metadata. Messages reference order or ticket conversation IDs. Client IDs are unique per room and sender. Call records store participants and state. Reports become support tickets. Uploaded conversation images are private MongoDB documents with validated signatures and controlled retrieval. Catalog uploads can use Cloudinary. Product reviews require a delivered purchase.

TTL indexes expire account tokens and GPS samples. MongoDB stores longitude before latitude in GeoJSON points. Redis can hold short-lived copies and power cross-instance Socket.IO fan-out. Production retention for messages, call history, tickets, invoices and audit records needs an operator-defined schedule.

## Checkout transaction

1. Find any prior order for the same customer and checkout key.
2. Validate the customer's selected address and the store postcode list.
3. Reserve capacity on a future slot.
4. Read active SKUs and allocate eligible stock in earliest-expiry order. Exclude stock expiring before delivery.
5. Validate coupon minimum, calculate integer totals, and save the order snapshot.
6. Clear the persistent basket and create a notification within the same commit.

A failed validation rolls back stock and capacity. Cancelled eligible orders and expired pending payments release the original allocations. MongoDB transaction retries resolve transient write conflicts. The order key handles a lost HTTP response. The payment worker checks expiry each minute. Captures received after an expired reservation enter refund review.

## Fulfillment and communication

During preparation, customers who selected “Contact me” can approve or decline a proposed replacement. The alternative must have the same pack unit and selling price. Approval moves inventory allocations in one transaction and preserves the purchased line as a snapshot. A pending proposal prevents packing. Warehouse staff can report damaged, spoiled or expired packs against a specific batch.

The operations fleet map refreshes active deliveries every five seconds. Its endpoint returns order references, delivery status, slot labels and current samples. Only warehouse and administrator accounts have access. Category performance uses delivered, paid merchandise before discounts, delivery fees and tax. Historical order lines without a category snapshot use their catalog category.

Warehouse or admin advances confirmed orders to preparing, then packed. Admin assigns an available partner. An assigned partner can accept, reject, collect and start delivery. Out-for-delivery creates an expiring verification code. A failed attempt commits its attempt counter. Five failures lock the code. The customer retrieves the code through the protected order view. Completion closes active tracking and delivery conversation access.

Support rooms bind a customer and an assigned agent. Delivery rooms bind the owner and assigned partner. Each socket event authenticates and checks current membership. The database write precedes a message acknowledgement. Calls use Socket.IO for invitation and ICE/SDP exchange. Media travels through WebRTC. An optional TURN shared secret issues expiring relay credentials. The browser stops local media when a call ends.

Coordinates are collected only after the partner selects Share GPS. Leaflet presents markers, timestamp, accuracy and stale status. Optional OSRM routing uses a configured base URL and address coordinates. Browser location sharing can stop when a tab is suspended or the device is locked. The PWA caches only its generic offline page and mark.

## Operational limits

Database transactions and change streams require a replica set. The default deployment assumes one market and one primary Node instance. Redis enables socket distribution, but horizontally scaled polling transports also need sticky sessions. Verify worker fan-out, message backpressure, failure recovery, backups and traffic capacity in staging. Notification enqueue after a change stream event has a failure window during outages. Production reconciliation should use durable resume tokens or an outbox.

The local UI uses one catalog response for client-side suggestions and cart product lookups. Expand this to paginated server suggestions and SKU lookups before growing beyond the configured page cap. The full acceptance gaps are tracked in TASKS.md.

