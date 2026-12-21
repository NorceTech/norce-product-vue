# BFF Endpoints

Part of `AGENTS.md`: its rules apply here too, and these bind like them. Read this before you add,
change or remove a route in `bff/index.js`. The checkout routes, on `main` only, are in
`docs/agents/checkout.md`. **Media CDN** is in `docs/agents/media-and-files.md`.
The table lists every route both branches share, but the rules for some are in their own files, and a change to such a route
needs that file too: the basket routes in `basket.md`, the list routes in `product-list.md`,
`/api/uniquename`, the badge filter in `/api/productpage` and why `/api/flags` stays unfiltered in
`product-page.md`, `/api/theme` in `theme.md`, and mock branches in `mock-data.md`.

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

`GET /api/theme?culture=xx` (`GetProductByPartNo`, `theme.json`) is left out of the table on purpose: it is demo plumbing in `bff/theme.js`, not part of what the lessons teach.

- **`/api/application`** — one `GetApplication` call gives the culture list, the primary culture (`PrimaryCulture`, Norce's `Cultures.Default`), the default currency (`Currency`, Norce's `Currencies.Default`), the storefront name (`Name`) and the owning client (`Client.Id`). The header title comes from there, not from a hard-coded string. Image addresses do not: the media host is configuration (see **Media CDN**), and `ClientId` is only read by `run.ps1 -a` without `-s`, to work out the shared media host.
