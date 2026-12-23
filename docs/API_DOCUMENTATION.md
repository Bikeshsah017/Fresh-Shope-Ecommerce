# API reference

The REST base is `/api/v1`. Successful data responses use `{"data": ...}`. Lists can also include `meta`. Mutation endpoints with no body return 204. Errors use `{"error":"message"}`. Product list pagination starts at 1. New orders use NPR and integer paisa. Historical orders without a currency field use INR. Inventory quantities are integer packs of the SKU's stated unit.

Open `/api/docs` or retrieve `/api/v1/openapi.json` for the route inventory. Swagger describes route parameters and authentication. The examples below supply the business-level payloads.

| Method and path | Purpose and access |
| --- | --- |
| POST /auth/register, /auth/login | Register with name, email and password, or sign in with email and password |
| POST /auth/refresh, /auth/logout | Rotate or revoke the refresh-cookie session |
| POST /auth/forgot, /auth/reset, /auth/verify | Issue or consume a one-use recovery/verification link |
| POST /auth/resend-verification | Send another verification link for the signed-in account |
| GET /products | Filter q, category, featured, organic, min, max, sort, page and limit |
| GET /products/:slug, /variants/:id | Product detail and related pack sizes |
| POST /products, PATCH or DELETE /products/:id | Administrator creates, edits or archives a SKU |
| POST /inventory | Warehouse/admin adjusts a batch using product, code, expires and signed delta |
| GET or PUT /basket | Read or replace owned lines and saved product IDs |
| POST /basket/merge | Merge guest state once per UUID key |
| GET or POST /addresses | List or create owned delivery addresses |
| GET /slots, /stores | View serviceability and future capacity |
| POST /quote, /orders | Price the owned basket or place an idempotent order |
| GET /orders, /orders/:id | Role/ownership-filtered order access |
| POST /orders/:id/status | Validate and apply an authorized transition |
| POST /orders/:id/payment, /orders/:id/verify-payment | Create Razorpay test order and verify capture |
| POST /payments/webhook | Raw signed payment event, exempt from browser CSRF header |
| GET /orders/:id/invoice, /payments | Owned invoice download and payment history |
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

Send `Authorization: Bearer <access>` for protected requests. Set `X-Fresh-Request: 1` on browser mutations. Send cookies with credentialed requests and use a configured Origin. Registration and login return `data.access` and `data.user`. Passwords require at least ten characters at registration. Clients should coalesce simultaneous refresh requests.

## Administration

Sign in as an administrator and open `/admin`. The following routes share the `/api/v1/admin` prefix and require an authenticated admin session. Mutation requests use the application's `X-Fresh-Request` header. Paginated responses use `{data:{rows,total,page}}` with 20 records per page.

| Route | Request and response |
| --- | --- |
| GET `/dashboard`, `/analytics` | Order metrics, sales and product aggregates, and latest orders. Optional `from` and `to` are inclusive Kathmandu dates in `YYYY-MM-DD` format. `interval` accepts day, week, month or year. Inventory, online partners and open refunds describe the current state. |
| GET `/orders`, `/payments` | Search order ID or customer/courier name with `q`. Filter by `status`, `paid` (`paid` or `unpaid`), customer ID, partner ID, store code or dates. Use `page` and `sort` (`newest`, `oldest`, `highest`, `lowest`). |
| GET `/orders/:id` | Masked order contacts, product snapshots, availability, store, timeline actors, verification and payment references. |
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

Retain the same key on a retry. Supported payment methods are COD, RAZORPAY with configured test keys, and SIMULATED outside production. Read the resulting order for the authoritative amount and timeline. Access failures return 401 or 403, hidden resources can return 404, and stock or state conflicts typically return 409.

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

