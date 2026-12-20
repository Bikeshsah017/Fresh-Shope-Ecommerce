# API reference

The REST base is `/api/v1`. Successful data responses use `{"data": ...}`. Lists can also include `meta`. Mutation endpoints with no body return 204. Errors use `{"error":"message"}`. Product list pagination starts at 1. New orders use NPR and integer paisa. Historical orders without a currency field use INR. Inventory quantities are integer packs of the SKU's stated unit.

Open `/api/docs` or retrieve `/api/v1/openapi.json` for the route inventory. Swagger describes route parameters and authentication. The examples below supply the business-level payloads.

| Method and path | Purpose and access |
| --- | --- |
| POST /auth/register, /auth/login | Register with name, email and password, or sign in with email and password |
| POST /auth/refresh, /auth/logout | Rotate or revoke the refresh-cookie session |
| POST /auth/forgot, /auth/reset, /auth/verify | Issue or consume a one-use recovery/verification link |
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

