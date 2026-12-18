# Basket

Part of `AGENTS.md`: its rules apply here too, and these bind like them. Read this before you change
a basket route, `mockBasket.js`, `useBasket.ts`, `basketRows.ts` or `CartDrawer.vue`.

**The basket's context is set by the BFF, never read from the browser.** A basket route takes the
culture from the query, a row id from its path and the basket id from the signed cookie (next
paragraph). Everything else Norce is told comes from `basketParams()`: no `pricelistSeed`, no
`currencyId`, and `createdBy` and `ipAddress` stated by the BFF. Norce prices a basket again on every call, by that call's `pricelistSeed`, and takes any of
the client's price lists in it, so a forwarded seed is a price hole: on Norce Open Demo, article
100015 was 249 kr in a basket without a seed and 72.99 kr with `pricelistSeed=22`, a member price
list that is not on the application (PEX-904). What a route adds to the query goes through
`URLSearchParams` too. Express decodes a route parameter, so written straight into the address, a
line number sent as `3%26pricelistSeed%3D22` would put the seed back.

**The basket id is the BFF's, in a signed cookie.** No basket route takes a basket id from the
browser. Norce's basket ids are a running number (four test baskets on Open Demo got 1043 to 1046),
so an id in the address lets a shopper count their way into other shoppers' baskets.
`rememberBasket()` sets the `basket` cookie from Norce's answer to `CreateBasket`, `basketIdFrom()`
reads it, and a route that needs a basket answers 404 without one. The cookie is signed with
`BASKET_COOKIE_SECRET` through `cookie-parser`, because a plain cookie is as easy to change as an
address: a value the BFF did not sign reads as no basket. It is `httpOnly`, `sameSite: 'lax'` and
limited to `/api`. Without the secret the BFF makes one up for the run and says so at startup, which
keeps a fresh clone working and forgets every basket at restart. Do not give the secret a default
value, in code or in `.env.example`: a secret that everyone has signs nothing. A basket POST has to be
JSON (one check ahead of the routes): a form on another site can post to `/api/basket`, the browser
would keep the cookie from the answer, and a form cannot send JSON. Tabs share the cookie, so
`useBasket.ts` reads the basket again when its tab comes back into view; the README names what that
leaves open under "What the sample simplifies".

**A basket is forgotten, not emptied.** `DELETE /api/basket` clears the cookie and calls nothing in
Norce, and the next add creates a new basket with `CreateBasket`. That is what "Start new basket"
does (`startNewBasket` in `useBasket.ts`). Do not delete the rows to get an empty basket: it is a
call per row, and it does nothing to a basket that has become an order. `GET /api/basket` forgets a
basket by itself when Norce answers `null` for it or `IsEditable: false`, which Norce's reference
describes as "no longer a basket": paid for or cancelled. `addItem` in `useBasket.ts` treats a 404
from the insert route as "no basket" and creates one with the item.

`UpdateBasketItem` needs `PartNo` next to the row's `Id`. Norce finds the row by the `Id`, but
answers 500 "Basket item must have PartNo." without one, so the update route sends both through
`toBasketItem()` and answers 400 when `PartNo` is missing, in mock mode too.

**Which basket rows the shopper chose is decided in `src/lib/basketRows.ts`, with a unit test per
rule.** A row's `Type` is its product's SKU type, not a kind of row, so a service, a download or a
package is chosen like any article (PEX-905). Fee rows are the types Norce's `Basket.CreateSummary`
sums as freight and fees: 3, 9 and 35. A row with a `ParentLineNo` belongs to that row, a package's
contents or a product a promotion added: it is shown under it and not counted. A package's contents
come back `IsEditable` true, so `IsEditable` alone does not tell. Quantity and remove are offered
only on a row the shopper chose that says `IsEditable`. The drawer and the badge read the same
functions, and so does checkout on `main`.

A basket route catches in both modes and answers through `basketFailed()`. The routes are async, and
in Express 4 an error that escapes an async route stops the whole BFF rather than failing the one
request; a throw from `mockBasket.js` used to do exactly that. `toBasketItem()` runs before the
`try`, so it must never throw: a `PartNo` or `Quantity` that is not text or a number is refused, not
converted, because JSON can carry an object that `String()` throws on (`{"PartNo": {"toString": 1}}`).

- **`LineNo` is stable** — Norce does not renumber basket rows when one is removed; a new row gets the highest `LineNo` plus one. `mockBasket.js` does the same. The basket calls are serialised in `useBasket.ts` for another reason: two quick adds on an empty basket would each create a basket.
