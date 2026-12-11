# AI Agent Reference

Technical reference for AI agents working on this codebase.

## Architecture

- **BFF (`bff/index.js`)** — Express server proxying Norce Commerce APIs (Product, Metadata, Shopping services) and NCO (Norce Checkout Order). Handles OAuth2 client_credentials flow with in-memory token caching.
- **Frontend (`productpage-vue/`)** — Vue 3 + Composition API + TypeScript. Uses `vue-router` (three routes under the culture: `/:culture/`, `/:culture/product/:uniqueName`, `/:culture/checkout`) and `vue-i18n`.
- **Mock mode** — BFF serves JSON from `/mockdata` only when `MOCK_DATA=true`; incomplete live configuration is a startup error, not a fall back to fixtures. The frontend must always call BFF endpoints — never fetch mock files directly. Use the shared `useMockData` flag for the mock branch in a route; re-reading `process.env.MOCK_DATA` misses the credentials-missing case. And run mock and live responses through the same shaping code — `/api/application` used to return the raw `GetApplication` object in mock mode, which silently removed the language selector.
- **`bff/mockBasket.js`** — in-memory basket for mock mode, so add/update/remove work offline. Mirrors the Shopping Service response shape. Prices are resolved from the mock catalogue server-side.

## Branches

- **`storefront`** — the whole Storefront course, basket included, with no checkout code (*Storefront Development*).
- **`main`** — that same base plus checkout: NCO and non-PSP payment (the upcoming Checkout course). Default branch.

**The basket belongs to `storefront`, not to checkout.** `basket-and-customers` is module 6 of the
Storefront course, so a participant who finishes that module and checks `storefront` out has to find
basket code there. The branch point follows the course, and the course ends at the basket.

**`storefront` is the base and `main` is built on top of it.** `git diff storefront main` is therefore exactly what checkout adds, and that diff is something the lessons ask participants to read — so it has to stay honest.

**Shared code is changed on `storefront`, and then `storefront` is merged into `main`.** Do not port a shared change to each branch separately. Two hand-kept-identical commits read fine right up until they differ by one line, and from then on the storefront-only change shows up as a *deletion* in the checkout diff. Merging keeps `storefront` an ancestor of `main`, so the relationship holds by construction instead of by discipline. Shared code here means the BFF product endpoints, `ProductCard`, `useHelpers`, the types and the locales.

Two consequences of that rule:

- **Everything on `storefront` is merged into `main` eventually.** A commit deliberately left unmerged breaks the ancestry, which is why this section is worded identically on both branches instead of saying "this branch".
- **Files that legitimately differ per branch** — the READMEs, and the parts of this file that describe checkout — are resolved in `main`'s favour during that merge. They still differ in content; `main` simply carries the later commit. The ancestry is about commits, not about files being identical.

Check the relationship with `git merge-base --is-ancestor storefront main`, which must succeed.

Dependency bumps follow the same rule. `.github/dependabot.yml` sends version updates to `storefront`, but GitHub always raises security updates against the default branch, `main`: make that bump on `storefront`, merge it forward, and close the Dependabot pull request.

## BFF Endpoints (main branch)

`storefront` carries everything down to the basket; the checkout block below is what this branch
adds. The tables are per branch — `storefront`'s stops after the basket.

| Endpoint | Norce Service Call | Mock file |
|---|---|---|
| `GET /api/products?culture=xx` | `ListProducts2` | `productlist.json` |
| `GET /api/productfilters?culture=xx` | `ListProductFilters2` | `productfilters.json` |
| `GET /api/productpage/:uniqueName?culture=xx` | `GetProductByUniqueName`, `ListPromotionsByProductUniqueName`, `ListFlags` in parallel, then `ListProductRelations` | the four below |
| `GET /api/product/:uniqueName?culture=xx` | `GetProductByUniqueName` | `products/<culture>/<uniqueName>.json`, else `product.json` |
| `GET /api/relations/:productId?culture=xx` | `ListProductRelations` | `relations.json` |
| `GET /api/promos/:uniqueName?culture=xx` | `ListPromotionsByProductUniqueName` | `promos/<culture>/<uniqueName>.json` of the product served, else `[]` |
| `GET /api/flags?culture=xx` | `ListFlags` | `flags.json` |
| `GET /api/uniquename/:productId?culture=xx` | `GetProduct` | `products/<culture>/<uniqueName>.json`, else `product.json` |
| `GET /api/application` | `GetApplication` (Metadata Service) | `cultures.json` |
| `GET /api/basket?culture=xx` | `GetBasket` (Shopping Service) | in-memory (`mockBasket.js`) |
| `POST /api/basket?culture=xx` | `CreateBasket` | in-memory |
| `DELETE /api/basket` | none: the BFF forgets the basket | none |
| `POST /api/basket/items?culture=xx` | `InsertBasketItem` | in-memory |
| `PUT /api/basket/items/:itemId?culture=xx` | `UpdateBasketItem` | in-memory |
| `DELETE /api/basket/items/:lineNo?culture=xx` | `DeleteBasketItem` | in-memory |

The product page makes one call, `/api/productpage`. The BFF composes it from `getProduct`,
`getPromos` and `getFlags` in parallel, then `getRelations` on the product's `Id` — one function per
Norce call, each with its own mock branch, so mock and live run the same orchestration. Keep the
composition in the BFF: a product page that sequences Norce calls from the browser is the pattern
the Storefront Architecture module warns against. Promotions, flags and relations degrade to `[]`
and are named in `errors`; only the product can fail the request. `GetProductByUniqueName` answers
an unknown name with 200 and `null`, not 404, so the endpoint checks for `null` itself. The four
functions take an optional `timeout` that goes on to `fetchData`, which applies it to the token
request too. Only `/api/productpage` passes one, `pageCallTimeout` (4 s): a cold token and two
rounds of reads stay under the browser's 15 s, so a hanging extra fails inside that instead of
holding the product. The single-call routes, the product list and the metadata reads make one
round and pass no timeout, so they keep the browser's full 15 s.

The four single-call routes below it are no longer used by the frontend. They stay because lessons
name them (the endpoint table in *Fetching Product Data*, the `/api/product/any-name` exercise in
*Storefront Architecture*), and are removed together with that lesson change, not before.

`/api/uniquename/:productId` is the product page's language switch. Unique names are per culture
(Open Demo's product 13 is `blaklader-4949-softshell-jakke` in sv-SE, `…-jacket` in en-GB), and
`GetProductByUniqueName` matches a name only in the requested culture or as the product's default
name — see `GetIdPartNoAndUniqueUrlNameByName`. So the page sends the `Id`, which is the same in
every culture, gets the name back from `GetProduct` and `router.replace`s to it. Page loads still go
by unique name, as the lessons teach. Back and Forward across a switch need no lookup: the culture
is in the address, so each entry says which culture its name belongs to. When the name is the same
in both, the page stays mounted and sees the culture change like a switch, so the language selector
marks its own navigation (`markSelectorSwitch` in `useCulture`) and only that one is looked up;
anything else is loaded as written.

**An address names either the whole product or one variant.** The product's shared unique name and
a variant's own unique name both find the same product. The product page selects the variant in
`Variants` whose `UniqueName` is the address, and starts on the first buyable variant only when the
address is the shared name. Read the variant from `Variants`, not from the root: by a variant's
name the root carries that variant's `PartNo`, but its price and stock are still the whole
product's (PEX-870, PROD-7699). A language switch on such a page sends the variant's `Id` with
`variant=true`, and `/api/uniquename` answers with the variant's name, so the switch keeps the
variant. A variant with no name in the new culture has no address of its own there: the answer is
then the shared name and the variant's `variantId`, and the page goes to the shared name with
`?variant=<Id>`, which `variantInAddress` reads. The language selector keeps the query, so the next
switch keeps the variant too. That query is this repo's choice, not something Norce defines. The root's `UniqueName` is always the shared name, whichever `Id` was asked for. A link
by the product's default name in another culture is found too, but neither the answer's names nor
its root say which variant it meant, so it opens like the shared name — see `variantNamedBy`.

**The variant chips are pure functions in `src/lib/variantSelection.ts`, with a unit test per rule.**
The state is the chips that are on and the variant they name. A chip can be clicked only when a
buyable variant has its value together with every other chip that is on, so a click never moves
another chip and the page never shows a variant other than the chips do. On a sparse catalog that
can leave no single click from one variant to another; **Clear selection** is the way there. A
variant without a facet has a **None** chip of its own in that row, so it is chosen like any other,
and the selector shows whenever there is a buyable variant to go to (`showsSelector`). Buyable is
Norce's `IsBuyable` with a price above 0, never `StatusId`: an Expiring item (status 3) is sold
until its stock runs out (PEX-901). The chips and the basket button read the same `isBuyable`. Keep
the rules in that file's header, and change a rule there and in its test, never by ranking
candidates in the page: every ranking tried on PEX-884 left some variant unreachable or moved a
chip the shopper had not clicked.

The product list routes, `/api/products` and `/api/productfilters`, build their query in
`listParams()`: the culture, `filter` and `searchString` from the browser, by name, and the rest from
the BFF. They used to pass the whole query string on, so `pricelistSeed=22` in the address listed a
member price list's prices and price facet (PEX-915). One of the three given twice or as an object
(`filter[a]=1`) gets 400, in mock mode too: dropped instead, the filter would vanish and the whole
category would be listed. The query is the cache key as well, so a parameter that is not passed on
cannot add a cache entry either.

The basket endpoints take only `PartNo` and `Quantity` from the browser — see `toBasketItem()`.
Forwarding a client-supplied price to `InsertBasketItem` is a price manipulation hole, and the wrong
pattern to copy into a real storefront. `CreateBasket` defaults `PaymentMethodId` and
`DeliveryMethodId` from the NCO configuration here, because NCO's initiate rejects a basket without
a delivery method; on `storefront` it sets neither, since there is no checkout to satisfy.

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

`GET /api/theme?culture=xx` (`GetProductByPartNo`, `theme.json`) is left out of the table on purpose: it is demo plumbing in `bff/theme.js`, not part of what the lessons teach.

## Key Conventions

- **Pedagogical code** — this is a training demo. Prefer clear, inline code over deep abstraction. Do not paper over an unclear API contract with a long fallback chain: find the right field and write down why.
- **Never send prices from the client** — basket calls carry `PartNo` and `Quantity` only. The BFF whitelists them in `toBasketItem()`. A browser-supplied price is a price manipulation hole and the wrong pattern for students to copy.
- **Price fields differ per service** — Product Service returns `Price` (ex VAT) and `PriceIncVat`. On a Shopping Service basket row the charged price is `PriceDisplay` / `PriceDisplayIncVat`, and `PriceOriginal` is the pre-promotion price. `Price` is not a price to show: it is a nullable snapshot taken when the basket is bought, and an open basket in Open Demo answers `0`.
- **Basket rows are not all products** — which are is decided in `src/lib/basketRows.ts`, described under the basket endpoints above. Use `productItems` / `feeItems` from `useBasket`, never raw `basket.Items`, for editable UI.
- **Money formatting** — use `formatMoney()` from `useHelpers`; the selected culture decides the format, never a hard-coded locale, and the currency is never hard-coded either. A product carries no currency: Norce prices it in the call's `currencyId`, and in the application's default currency when the call names none, as no call from this BFF does (`CallContext.CurrencyId` in commerce-service). So product prices use `Currency` from `/api/application`, provided as `currency` in `main.js`, and the basket its own `CurrencyCode`. `Product.CurrencyCode` does not exist; reading it gave SEK on every market.
- **Types are enforced** — `npm run typecheck` (`vue-tsc --noEmit`) must pass; `npm run build` runs it first.
- **`npm test` in `productpage-vue/`** runs the Vitest unit tests (`src/**/*.test.ts`). Only pure modules have them; there is no component test setup.
- **Costs never reach the browser** — products and baskets pass through unmapped, except the merchant's costs: `withoutCosts()` drops `CostPurchase` and `CostUnit` from a product and each of its variants, `basketWithoutCosts()` drops `Cost` and `CostUnit` from basket rows. A new route that returns a product or a basket goes through them.
- **CSS** — plain CSS in separate `.css` files imported by components, plus a global `style.css`.
- **TypeScript types** — interfaces live in `src/types/`. Basket types are in `Basket.ts`.
- **Norce filter format** — `key1|val1,val2;key2|val3`. `parf` is the exception: its values join with `*` (AND between parametrics, OR within one), and its tokens are `L<pid>_<valueId>`, `M<pid>_<valueId>` or `V<pid>_<from>-<to>`.
- **`/api/application`** — one `GetApplication` call gives the culture list, the primary culture (`PrimaryCulture`, Norce's `Cultures.Default`), the default currency (`Currency`, Norce's `Currencies.Default`), the storefront name (`Name`) and the owning client (`Client.Id`). The header title comes from there. Image addresses do not: the media host is configuration (see **Media CDN**), and `ClientId` is only read by `run.ps1 -a` without `-s`, to work out the shared media host.
- **The culture lives in the address** — `/sv-SE/product/…`, the code exactly as `GetApplication` returns it. Unique names are per culture, so a product address only means something with its culture; kept in localStorage, a shared link, a bookmark or Back after a language switch found nothing. The router is the only writer of `useCulture`'s ref (`router.afterEach`), so the language selector navigates instead of setting it, and links to a named route keep the culture without passing it, because Vue Router fills a missing required param from the current address. An address without a culture (`/`, an old `/product/:uniqueName` or `/checkout`) goes to the application's primary culture, the same one Norce answers in when a call names none — that is the point being shown, so there is no browser-side memory of the last choice. A culture the application does not offer is moved to the primary culture in `App.vue`.
- **`/api/theme` is demo-only, not a pattern** — it lets one demo codebase look different per tenant without a CMS; a real storefront keeps brand styling in frontend code or a CMS, not in a hidden PIM product. Keep it beside the lesson code: the BFF part lives in `bff/theme.js` with one line in `index.js`, the frontend part in `useTheme.ts` and `BrandMark.vue`, and nothing else may depend on it. Every file carries a comment saying so. The theme product is brand colour, logo font and logo from a hidden product (`npv-theme-<applicationId>`, status 4, locked, no price, in a category of its own outside `CATEGORY_SEED` with the `theme_*` parametrics linked), fetched with `GetProductByPartNo` and `statusSeed=4,5`. `GetApplication` does not return the application's Description, which is why it is not used. Parametrics are keyed on `Code` and read from `Value2`; everything is validated and whitelisted, and no theme means the default style. The theme is read without culture unless the product sets `theme_per_culture`.
- **`run.ps1 -ApplicationId <id> -CategorySeed <id>`** — switches tenant and root category without editing files. Neither dotenv nor Vite's loadEnv overrides variables already in the environment, which is what makes it work.
- **`RangeSlider.vue`** — shared two-handle slider used by the price filter and every numeric parametric, so they stay consistent. It owns the step-to-value mapping, including the logarithmic one for very wide spans.
- **Nothing tenant-specific in source** — `APPLICATION_ID`, `CATEGORY_SEED`, the slug in `API_BASE`, the NCO merchant/channel/payment method and the media CDN host are configuration, with no defaults in code. `categorySeed` used to be hard-coded as `5` in three places and `APPLICATION_ID` defaulted to NOD's `1042`, which made switching tenants a source edit. The one place that names a tenant is the launchers' fixture host (see **Media CDN**), because the fixtures are that tenant's.
- **The slug is the tenant's own** — in `API_BASE` and in the media host. Another slug can answer on the API, because the application id selects the application, but Norce traces calls by slug and a slug that is not yours can be turned off. So do not describe any slug as one that reaches most tenants, and do not give `run.ps1` a default for it. `bff/.env.example` carries Norce Open Demo's own slug, `norce-open-demo`, so that the example shows a client's own slug in use.
- **Mock mode is asked for, never fallen into** — `MOCK_DATA=true` and nothing else. `run.ps1 -Mock` sets it for one run whatever `bff/.env` says, and refuses to be combined with `-a`, `-s` or `-e`. Missing credentials are a startup error naming what is absent, because the old fallback served the Open Demo fixtures whenever `.env` was incomplete: a working storefront showing the wrong tenant, which reads as success. `run.ps1` sets `MOCK_DATA=false` when `-a`, `-s` or `-e` names a tenant or host, and it has to be the script that does it — by the time `index.js` reads `process.env`, a value from the command line and one from `bff/.env` are indistinguishable.
- **The root `package.json` only drives the two packages** — no dependencies of its own, so its lockfile is gitignored. `npm install` there installs `bff/` and `productpage-vue/` (`postinstall`), and `npm run dev` runs `scripts/dev.js`, which starts both and sets `MOCK_DATA=true` and the fixtures' media host when `bff/.env` is missing, as `run.ps1` does. That is the documented fresh-clone path on every OS, so keep it working with Node and Git alone. The Node.js minimum (22, from vue-i18n's `engines`) is in `scripts/check-node.js` and the root `engines`; change both together.
- **`run.ps1 -s <slug> -e <environment>`** composes the API host and the media host from the one slug, and sets `NCO_BASE` to the API host. Moving one without the other puts Commerce and Checkout in different environments, which fails deep in the order flow rather than at startup. Production has no environment segment in the host name. `-e` without `-s` is an error.
- **`run.ps1 -a <id> -c <id>` alone must keep giving a working site**, products and images, for any application the credentials reach. It is how the repo's owner moves between clients without looking up a slug. The API calls keep the host in `bff/.env`. For images the script asks the running BFF's `/api/application` for `ClientId` and sets `VITE_MEDIA_CDN_HOST` to the shared host with that id, `https://media.<environment>.cdn-norce.tech/<clientId>`, for that run (`Get-SharedMediaHost`). That is launcher convenience and says so: keep it in `run.ps1`, out of `cdnImg` and everything else the lessons teach, and keep `-s` and the texts pointing at the client's own slug as the right way.
- **Checkout writes** — the basket and NCO endpoints create rows in whatever tenant the BFF is pointed at. The switch that changes tenant also decides where those rows land, which is why live mode says so at startup.
- **Media CDN** — an image or file address is the client's media host followed by the `Key`: `https://<client-slug>.<environment>.cdn-norce.tech/<fileKey>`, no environment segment in production. The host is `VITE_MEDIA_CDN_HOST`, per client and with no default in `useHelpers.ts`; unset, `cdnImg` returns `''` and the console says what is missing, and it says the same about the shared host on its own, which a `.env` from before still holds. That check must not catch the shared host followed by a client id, which serves and is what `run.ps1 -a` without `-s` sets. Recommend the slug host whatever Norce Admin shows: Admin can show `media.<environment>.cdn-norce.tech/<clientId>/`, the default a client is set up with, and the repo used to build that form from `Client.Id`. Do not go back to it. The launchers set the host to Norce Open Demo's on a mock run with no `bff/.env` (`scripts/dev.js`, `run.ps1`) and on `run.ps1 -Mock`, since the fixtures' images are there. With a `bff/.env` that says `MOCK_DATA=true`, `productpage-vue/.env` decides. A file's address comes from its `Key` (`fileUrl`); only an embedded file (`Type` 6, a link such as YouTube) has its address in `Path`, and no `Key`. On any other file `Path` is empty or a file name, never an address: an import through Norce Connect sets it to the name of the file it downloaded (PEX-940).
- **Which flags are badges is configuration** — `BADGE_FLAG_GROUPS` in `bff/.env`, flag group ids, no default: unset, no flag is a badge. Flag groups are client data (`ProductFlag.GroupId`: "client specific"), and a group can hold internal flags next to the campaign ones; `showFlag` used to hard-code Open Demo's groups 1 and 4, and group 4 holds "Exclude from Dynamic pricing SE". `/api/productpage` filters the flag list to those groups, so a flag that is not a badge never reaches the browser, and the page shows the ones in the product's `FlagIdSeed`. The filter sits after the product check, inside the gap the lesson's quote of that handler already marks, so the quoted lines are unchanged. `/api/flags` still returns `ListFlags` whole, as the lessons describe it. The launchers set Open Demo's group 1 wherever they set the fixtures' media host, and `run.ps1 -a` with another application than `bff/.env`'s sets it to a space, which reads as none: the groups in `bff/.env` are that application's.
- **A file's `Type` is its format, its `Id` is what it is for** — `Type` is one of Norce's predefined file types (`tFileType`): 1 jpg, 2 gif, 8 png, 3 pdf, 6 embedded, and some the browser cannot show (tif, eps). The gallery takes 1, 2 and 8, the set Norce's own `ProductMapper` counts as images; `Type === 1` alone dropped every png. `Id` names a file type the client defines (front image, data sheet; `ListFileTypeIds`) and `Code` is that file type's code, both client data, so the page does not look for a particular one: it offers every PDF, labelled by the file's `Description`.
- **`LineNo` is stable** — Norce does not renumber basket rows when one is removed; a new row gets the highest `LineNo` plus one. `mockBasket.js` does the same. The basket calls are serialised in `useBasket.ts` for another reason: two quick adds on an empty basket would each create a basket.
- **The price filter includes both ends** — `prcf|true_<from>-<to>` matches `from <= price <= to`. The slider works in whole numbers, so `ProductListView` widens Norce's bounds to whole numbers (floor and ceil) instead of adding to the upper end.
- **A 5xx from the BFF does not mean the BFF is down** — it answered; an upstream Norce call failed. Only a missing response means unreachable.
- **Names can carry HTML entities** — Norce returns text as it is stored, and Norce Open Demo has a product named `…13&quot;`. Show product names through `decodeEntities()` in `useHelpers`; `ProductCard` and `getAlt` already do. Vue escapes `{{ }}`, so without it the entity shows as written.
- **`ProductCard.vue`** — reuse for any product grid. Extend with props rather than duplicating.
- **`RouterView` is keyed on the page, not the culture** — the path without its culture segment. Another product is another page, so it is built from scratch; keyed on culture alone, a related-product link changed the URL and nothing else. A language switch keeps the view, so every view that shows culture-specific data watches the culture itself. A new view must do the same, or it keeps the old language. `ProductPage` takes the culture as a prop and watches that: only a living page on the same unique name sees it change, so Back to the product in another language is a new page rather than a switch.
- **`useBasket.ts`** — composable managing basket state and all basket API calls. It holds no basket id: the BFF keeps it in a signed cookie. `startNewBasket()` asks the BFF to forget the basket and deletes nothing in Norce, and the checkout forgets it through the BFF once the order is placed.
- **Translations** — all user-facing strings use `vue-i18n` keys in `src/locales/en.json` and `sv.json`.

## Updating Mock Data

Use the HTTP files in `fetchdata/` to refresh `/mockdata` JSON files from a live Norce environment.

The product fixtures are `mockdata/products/<culture>/<uniqueName>.json`, what
`GetProductByUniqueName` answered for that name in that culture: one per product's shared name and one
per variant's own name, because Norce answers a variant's name with that variant's `Id` and `PartNo`
at the root. Capture that answer rather than imitate it in code. `bff/mockProducts.js` picks the
capture; it is mock scaffolding and says so, it is the only mock code that knows about products, and
the live calls stay free of it. A name it lacks in the asked culture - the product list fixture has
sv-SE names only - or an `Id` gets the product's capture by its shared name; anything else gets
`product.json`.

Promotions are captured the same way, `mockdata/promos/<culture>/<uniqueName>.json`, what
`ListPromotionsByProductUniqueName` answered for that name in that culture. `mockPromos` in
`bff/mockProducts.js` returns the capture for the name asked for, and otherwise the capture for the
shared name of the product `mockProduct` serves, or `[]`: the promotions on a mock page belong to
the product the page shows. One promotions file for every product put the Trejon's promotion on
the chainsaw (PEX-941). Which promotions apply is Norce's decision; do not work it out in the BFF
from the promotions' `ProductFilters`.

A new product needs a request per name and culture in `fetch.http`, for the product and for its
promotions, and nothing else.

Mock mode does not filter: `/api/products` returns `productlist.json` whatever the query. That is a
limitation, not a gap to fill with filtering code in the mock.
