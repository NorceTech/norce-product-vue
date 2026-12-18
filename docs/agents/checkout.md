# Checkout

Part of `AGENTS.md`: its rules apply here too, and these bind like them. Read this, after
`docs/agents/basket.md`, before you change a checkout route, `CheckoutView.vue` or anything named `NCO_`.

`storefront` carries everything down to the basket; the checkout block below is what this branch
adds. The tables are per branch — `storefront`'s stops after the basket.

### Checkout (NCO) — this branch only

These go to NCO rather than to Commerce Services, through three configured bases: `NCO_NORCE_ADAPTER`,
`NCO_NONPSP_ADAPTER` and `NCO_ORDER_API`, all under `NCO_BASE`.

| Endpoint | NCO call | Mock file |
|---|---|---|
| `POST /api/checkout/initiate` | `POST {norce-adapter}/api/v1/orders` | `checkout-initiate.json` |
| `POST /api/checkout/nonpsp/orders/:orderId/payments` | `POST {nonpsp}/api/checkout/v1/orders/:orderId/payments` | `checkout-payment.json` |
| `PUT /api/checkout/nonpsp/orders/:orderId/payments/:paymentId` | `PUT {nonpsp}/.../payments/:paymentId` | `checkout-payment.json` |
| `POST /api/checkout/nonpsp/orders/:orderId/payments/:paymentId/complete` | `POST {nonpsp}/.../payments/:paymentId/complete` | `checkout-complete.json` |
| `PUT /api/checkout/orders/:orderId/customer/billing` | `PUT {order-api}/api/v0/checkout/orders/:orderId/customer/billing` | `checkout-billing.json` |
| `PUT /api/checkout/orders/:orderId/customer/shipping` | `PUT {order-api}/.../customer/shipping` | `checkout-shipping.json` |

`NCO_TOKEN`, `NCO_MERCHANT`, `NCO_CHANNEL` and `NCO_PAYMENT_METHOD_ID` are tenant-specific and have no
defaults in code. `ncoNotConfigured()` answers 503 naming whichever are missing, rather than letting a
live call fall through to another tenant's fixtures.

**NCO has a token of its own.** Commerce calls carry the OAuth token from `getAuthToken`. NCO calls
carry `NCO_TOKEN`, a static Bearer token that Norce provisions for one merchant, with `x-merchant` and
`x-channel`. Never fall back from one to the other: NCO answers the Commerce token with 401 "Token not
authorized for this merchant", on playground too (read calls to the order API and both adapters,
2026-12-01).

**`/api/checkout/initiate` takes nothing from the browser but the culture, and builds the NCO request
itself.** The culture comes from the query and the basket from the signed cookie, as on the basket
routes, so it answers 404 without a basket. `cartReference` and `currency` come from the basket as
`GetBasket` answers it. Do not pass the browser's body on: the Norce adapter reads `priceListSeed` and
`country` from it too (`OrdersController.CreateOrder` in checkout-norce-adapter), so the browser would
choose the price list its order is priced by. The address forms start on `DEMO_COUNTRY` (`SE`, Open
Demo's market) in `CheckoutView.vue`, marked as a demo default.

**An order or payment id from the path goes into the NCO address through `ncoIdsFrom()`.** Express
decodes a route parameter, so `a%2F..%2Fx` arrives as `a/../x`, and written in as it is, it sends the
call, NCO token and all, to another path on the NCO host. `ncoIdsFrom()` encodes each id as one segment
and answers 400 for `.` and `..`, which encoding leaves as they are and the URL still resolves as dot
segments. It checks nothing stricter, since NCO does not document its id format. It runs in mock mode
too, and a new checkout route that takes an id from the path uses it.

**The completion forgets the basket.** When NCO answers the complete call, the BFF clears the basket
cookie, in mock mode too, but only when the request brought the cookie: a form posted from another site
brings none (`sameSite: 'lax'`), so it cannot reset the basket. `CheckoutView.vue` then reads the basket
again, which empties the drawer. It also starts the checkout over when the basket changes under it, as it
does when another tab starts a new basket, so an order is never placed for a basket the page no longer
shows.
Nothing in Norce is deleted: a placed order's basket cannot be changed, and `DeleteBasketItem` on one
answered 200 and left the row in place (Open Demo, basket 1046, PEX-904). The next add creates a new
basket with `CreateBasket`.
