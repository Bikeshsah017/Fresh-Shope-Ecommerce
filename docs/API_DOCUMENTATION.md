# API reference

The REST base is `/api/v1`. Successful data responses use `{"data": ...}`. Lists can also include `meta`. Mutation endpoints with no body return 204. Errors use `{"error":"message"}`. Product list pagination starts at 1. New orders use NPR and integer paisa. Historical orders without a currency field use INR. Inventory quantities are integer packs of the SKU's stated unit.

Open `/api/docs` or retrieve `/api/v1/openapi.json` for the route inventory. Swagger describes route parameters and authentication. The examples below supply the business-level payloads.

| Method and path | Purpose and access |
| --- | --- |
| POST /auth/register, /auth/login | Both require email and password. Registration accepts an optional display name (`name`, 2 to 80 characters after trimming), requires 10 to 128 password characters and signs the customer in immediately. The default display name is the part of the email before @. Neither endpoint sends email or requires a code. |
| GET /auth/portals | Returns the storefront origin for staff sign-in. |
| POST /auth/refresh, /auth/logout | Rotate or revoke the refresh-cookie session |
| GET /products | Filter q, category, featured, organic, offers, min, max, sort, page and limit. Use `offers=true` for discounted products. |
| POST /products/saved | Look up up to 500 public product IDs in `ids`. Includes exact saved packs and applies filters before pagination. |
| GET /staff | Administrator only. Search by partial name or exact email with `q`, then use `page` and `meta.hasMore`. Results mask emails. |
| PATCH /staff/:id | Administrator only. Pass `role` and optionally `previousRole` to detect stale changes. Rejects self changes and active courier reassignment. Role changes revoke existing sessions. |
| GET /products/:slug, /variants/:id | Product detail and related pack sizes |
| GET /archived-products | Admin-only archived catalog, with the same pagination and variant options as the active catalog |
| GET /product-photos/:id | Public, immutable WebP product image. |
| POST /products, PATCH or DELETE /products/:id | Administrator creates, edits or archives a SKU |
| POST /inventory | Warehouse/admin adjusts a batch using product, code, expires and signed delta |
| GET or PUT /basket | Read or replace owned lines and saved product IDs |
| POST /basket/merge | Merge guest state once per UUID key |
| GET or POST /addresses | List or create owned delivery addresses |
| GET /slots, /stores | View serviceability and future capacity |
| POST /quote, /orders | Price the owned basket or place an idempotent order. Checkout sends `expected.lines` and `expected.total` in minor units with the order. A mismatch returns 409 and rolls back the reservation. |
| GET /orders, /orders/:id | Role/ownership-filtered order access |
| POST /orders/:id/status | Validate and apply an authorized transition |
| POST /orders/:id/payment, /orders/:id/verify-payment | Create a Razorpay order in the configured mode and verify capture |
| POST /payments/webhook | Raw signed payment event, exempt from browser CSRF header |
| GET /orders/:id/invoice, /payments | Owned invoice download and payment history |
| POST /orders/:id/assignment | Assigned courier accepts or declines with an `accept` boolean. Pickup requires acceptance. |
| POST /orders/:id/retry-delivery | Admin returns a failed delivery to dispatch. Provide a `slot` ID to reschedule within the same store. |
| POST /orders/:id/delivery-code | Customer renews a locked or expired code for their own out-for-delivery order. Read the new code on the order detail page. |
| GET, POST or DELETE /conversations/:room/block | Members can inspect the block state, block a room or remove their own block. |
| POST /refunds, PATCH /refunds/:id | Customer return request and admin decision |
| GET /tracking/:id, /routing/:id | Authorized active delivery location and optional road route |
| GET or POST /tickets, PATCH /tickets/:id | Owned tickets, staff assignment and resolution |
| GET /conversations/:room/messages | Membership-checked history, up to 50, optional before cursor |
| POST /conversations/:room/images | Private multipart upload, image field, up to 2 MiB |
| POST /assistant | Bounded catalog, policy, recipe and owned-order queries |
| GET /analytics, /forecast, /audit, /reports/orders.csv | Operational metrics, sales estimates and reports |
| GET /sales-mix, /active-deliveries | Administrator sales breakdown by category and SKU, or an operations-only list of active deliveries and latest location samples |
| POST /orders/:id/substitutions, PATCH /substitutions/:id | Staff propose an equal-price replacement and the owning customer accepts or declines |
| POST /orders/:id/auto-assign, POST /wastage | Admin assigns an available partner by current workload, or warehouse staff record a batch loss |
| GET /notifications, /history/calls, /loyalty | Current user's notifications, call history and points |

Catalog and variant reads accept an optional `store` code. Quotes accept a `slot` ID to check sellable quantities before checkout. Product creation accepts `openingStock` with `store`, `qty`, `code` and `expires`. A product update can set `parent` to an active base SKU ID or `null` for a standalone listing. Set `active` to true to restore an archived SKU.

Paid cancellations and captured payments after reservation expiry create mandatory refund requests. An admin approves each request and confirms processing separately. A mandatory refund cannot be rejected.

Send `Authorization: Bearer <access>` for protected requests. Set `X-Fresh-Request: 1` on browser mutations. Send cookies with credentialed requests and use a configured Origin. Registration and login return `data.access` and `data.user`. Passwords require at least ten characters at registration. Clients should coalesce simultaneous refresh requests.

## Administration

The main login handles every account role. Staff browser logins receive a workspace destination and an HttpOnly staff cookie. The staff app refreshes through the central auth origin with `/api/v1/auth/staff/refresh` and signs out with `/api/v1/auth/staff/logout`. Opening a staff bookmark while signed out returns to the main login. Public registration always creates a customer. The following routes share the `/api/v1/admin` prefix and require an authenticated admin session. Mutation requests use the application's `X-Fresh-Request` header. Paginated responses use `{data:{rows,total,page}}` with 20 records per page.

| Route | Request and response |
| --- | --- |
| GET `/dashboard`, `/analytics` | Order metrics, sales and product aggregates, and latest orders. Optional `from` and `to` are inclusive Kathmandu dates in `YYYY-MM-DD` format. `interval` accepts day, week, month or year. Inventory, online partners and open refunds describe the current state. |
| GET `/orders`, `/payments` | Search order ID or customer/courier name with `q`. Filter by `status`, `paid` (`paid` or `unpaid`), customer ID, partner ID, store code or dates. Use `page` and `sort` (`newest`, `oldest`, `highest`, `lowest`). |
| GET `/orders/:id` | Masked order contacts, product snapshots, availability, store, timeline actors, verification and payment references. |
| POST `/customers/:id/contact` | Submit an operational reason to reveal the account email and saved delivery addresses. Access is audited and the response is marked no-store. |
| POST `/orders/:id/contact` | Submit a `reason` of 4–180 characters. Records an audit entry before returning available order-linked contacts. |
| POST `/orders/:id/reconcile`, `/orders/:id/refund` | Verify a provider capture or request a full refund with a reason. Existing `/refunds/:id` handles approval and settlement. |
| GET `/reports` | `format=csv` exports matching orders. `format=pdf` exports aggregate metrics and trends. Amounts labeled `total_minor` are in the order's original currency. |
| GET `/people-options` | Search up to 40 customer or courier names using `role` and `q` for order filters. |
| GET `/customers`, `/delivery-partners`, `/customers/:id` | Paginated directories accept `q` and `page`. Customer details include recent orders and support tickets. |
| POST `/delivery-partners`, PATCH `/people/:id` | Create a courier with name, email, initial password and optional business phone. Update customer `restricted` or courier `online` with a Boolean. |
| GET and PATCH `/categories` | Counts by category and audited rename with `{from,to}`. |
| GET `/inventory` | Page through batches and view recent inventory adjustments. The existing `/inventory` mutation accepts a store code. |
| GET `/notifications`, PATCH `/notifications/:id` | Paginated history with a total unread count. Set `read` on the signed-in admin's own notice. |
| GET `/conversations` | Assigned dispatch, packing, customer service and ticket conversations with unread counts. |

New order records can include a private contact snapshot, product SKU/image/original-price snapshots, packing staff ID and payment timestamp. User records can include a private courier business phone, a profile image and a restriction flag. The role enum adds `dispatch`. Existing records need no backfill. The order detail schema keeps contacts out of ordinary queries, and returns only masked values until the reasoned disclosure endpoint is called.

Staff roles continue to use `/orders/:id/status`, `/orders/:id/auto-assign`, `/active-deliveries`, `/routing/:id` and `/tracking/:id`. The `dispatch` role can manage packed and active deliveries. Full administrative reports and contact disclosure require the `admin` role. Existing delivery records with no contact snapshot or payment timestamp display those fields as unavailable.

## Checkout example

Persist the basket with `PUT /basket` and a body like `{"lines":[{"product":"<sku-id>","qty":2}]}`. Create or select an address and choose a slot from the API. Submit:

```json
{
  "address": "<owned-address-id>",
  "slot": "<available-slot-id>",
  "key": "<client-generated-uuid>",
  "method": "COD",
  "coupon": "",
  "notes": "",
  "substitution": "Contact me"
}
```

For a new address, send an object such as `{"label":"Home","line":"12 Example Street","postcode":"3060801"}` in the address field. The server saves it with the successful order. The store's postcode list is available from `GET /stores`.

Retain the same key on a retry. Supported payment methods are COD, RAZORPAY with matching mode and credentials, and SIMULATED outside production. The API records the Razorpay environment in `gatewayMode`. Read the resulting order for the authoritative amount and timeline. Access failures return 401 or 403, hidden resources can return 404, and stock or state conflicts typically return 409.

## Socket.IO

Connect to the API origin with `auth: {access}`. Client events receive an acknowledgement shaped like `{ok:true,data}` or `{ok:false,error}`. Customer/partner communication uses `order:<id>`; ticket communication uses `ticket:<id>`. Membership comes from current database records.

| Event | Payload or use |
| --- | --- |
| message:send | room, clientId UUID, text, optional private attachment ID |
| message:new | Persisted message delivered to authorized participant accounts |
| message:read, message:typing | room |
| tracking:update | order, lat, lng, accuracy, at (epoch ms), optional development simulated flag |
| tracking:point | Stored GeoJSON point, sample time, accuracy and order ID |
| call:invite | room and video boolean |
| call:accept, call:reject, call:end | id of current call |
| webrtc:offer, webrtc:answer, webrtc:ice-candidate | id and browser-produced payload |
| rtc:config | Request configured ICE server definitions |
| notification | Newly stored in-app notification |

The browser reconnects, refreshes order state and reloads persistent conversation history. Signaling requires a currently authorized conversation and accepted call. Never put coordinates, tokens, media descriptions or message bodies in public URLs or application logs.


The admin product form submits multipart form data with a JSON `product` field and an `image` file. Create requires the photo for multipart requests. Edits can omit it to preserve the current photo. JPEG, PNG and WebP inputs up to 2 MiB and 24 megapixels are decoded and resized to fit 1200 × 1200. Photo bytes and the product reference are committed in one MongoDB transaction. Existing JSON catalog clients remain supported.
