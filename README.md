# Norce Academy – Checkout

A Vue 3 webshop storefront with checkout flow, built on **Norce Commerce**. Used as a training demo for the upcoming Norce Academy Checkout course.

This project extends the storefront (product listing, filtering, product detail) with a **basket**, **Norce Checkout Order (NCO)**, and **non-PSP payment** flow.


## What You'll Learn

This checkout demo builds on the storefront and adds:

- **Basket management** — add/update/remove items via the Norce Shopping Service, with client-side state management in a Vue composable (`useBasket`).
- **Cart drawer** — slide-out cart UI with quantity editing and item removal.
- **NCO integration** — initiate a checkout order, update billing/shipping, and handle the payment flow via Norce Checkout Order APIs.
- **Non-PSP payment** — a simplified payment adapter that skips external payment providers, useful for B2B or invoice-based flows.
- **All storefront features** — product listing with `ListProducts2`, filters with `ListProductFilters2`, product detail with `GetProductByUniqueName`, variant selection, multi-language support with the culture in the address (`/sv-SE/product/…`), and mock data mode.


## Project Structure

```
├── bff/                    # Node.js Express BFF
│   ├── index.js            # All endpoints: products, basket, NCO
│   ├── theme.js            # Demo-only storefront theme, not part of the lessons
│   └── .env.example        # Environment variable template
├── productpage-vue/        # Vue 3 frontend (Vite)
│   └── src/
│       ├── views/          # ProductListView, ProductPage, CheckoutView
│       ├── components/     # ProductCard, LanguageSelector, PromoStrip, CartDrawer
│       ├── composables/    # useCulture, useHelpers, useBasket
│       ├── services/       # api.ts — all BFF calls
│       ├── types/          # TypeScript interfaces (incl. Basket types)
│       └── locales/        # en.json, sv.json
├── mockdata/               # JSON fixtures for mock mode
├── bff/mockBasket.js       # In-memory basket used in mock mode
├── package.json            # npm install / npm run dev for both packages
├── scripts/                # What those two run: dev.js, check-node.js
├── run.ps1                 # PowerShell script to start everything
└── fetchdata/              # HTTP files for refreshing mock data
```


## Quick Start

### Prerequisites

- **Node.js 22 or later**, which comes with npm. Check with `node --version`.
  If the command is not found, or the version is lower, install the LTS version
  from [nodejs.org](https://nodejs.org) and open a new terminal. `npm install`
  stops and says so when the version is too old.
- **Git**.

No Norce credentials are needed to start: without a `bff/.env`, the storefront
runs on the fixtures in `mockdata/`.

### Start

The same commands in PowerShell, cmd, bash or zsh:

```bash
git clone https://github.com/NorceTech/norce-product-vue.git
cd norce-product-vue
npm install
npm run dev
```

Open `http://localhost:5173`. `Ctrl+C` stops it.

That is `main`, the checkout demo. For *Storefront Development*, run
`git checkout storefront` before `npm install`; see [Branches](#branches).

The repository holds two npm packages, `bff/` and `productpage-vue/`, and the
`package.json` in the root only drives them: `npm install` there installs both,
and `npm run dev` starts both in one terminal — the BFF on port 3000, the
frontend on 5173. With no `bff/.env` yet, it sets `MOCK_DATA=true` for that run
and says so, and points the images at the media host the fixtures come from.
Once `bff/.env` exists, the `.env` files decide; see
[Configuration](#configuration).

### One terminal per package

`npm run dev` in the root does what these two terminals do, after `npm install`
in the root:

**Terminal 1 — BFF:**
```bash
cd bff
npm run dev
```

Started like this, the BFF does not pick the fixtures for you: without
`bff/.env` it says what is missing and stops. Create the file first, as under
[Configuration](#configuration); the example ships with `MOCK_DATA=true`.

`npm run dev` runs the BFF under `node --watch`, so editing `index.js` or
`mockBasket.js` reloads it — no manual restart. (`npm start` runs it without
watching.) A reload resets the in-memory mock basket, so a cart you built up in
mock mode empties when you edit the backend.

The frontend needs no restart at all: Vite hot-reloads components, styles and
translations. Two things it does not pick up, because they are only read at
startup — `productpage-vue/.env` and `bff/.env`.

**Terminal 2 — Frontend:**
```bash
cd productpage-vue
npm run dev
```

Started like this, the frontend reads the media host from
`productpage-vue/.env`. Create that file first too; without it the pages work
but no image has an address.

TypeScript is checked with `vue-tsc`, not just transpiled away. `npm run build`
runs the check first; to check without building:

```bash
cd productpage-vue
npm run typecheck
```

### `run.ps1` (Windows PowerShell)

```powershell
.\run.ps1
```

This installs dependencies (if needed), starts both the BFF and the frontend, and opens `http://localhost:5173` in your browser. Press `Ctrl+C` to stop.

Four switches point it somewhere else without editing a file, each with a short form:

| Switch | Short form | Meaning |
|---|---|---|
| `-ApplicationId` | `-a` | Which application (storefront) to show |
| `-CategorySeed` | `-c` | Root category the product list is scoped to |
| `-Slug` | `-s` | Your slug, in the API host name and the media CDN host name |
| `-Environment` | `-e` | `playground`, `stage` or `prod`; needs `-s` |

```powershell
.\run.ps1 -a 1042 -c 5                 # Norce Open Demo, on the API host bff/.env names
.\run.ps1 -a 1234 -c 7                 # another application on that host, without its slug
.\run.ps1 -a 1234 -c 7 -s acme         # application 1234 by its own slug, acme, on playground
.\run.ps1 -a 1234 -c 7 -s acme -e prod # the same in production
```

`-s` has no default, and `-e` is `playground` when `-s` comes without it. The
slug is yours: Norce's documentation calls it "your unique merchant
identifier". Another slug may answer on the API too, because the application id
selects the application, but calls made by a slug that is not yours cannot be
traced to you, and that slug can be turned off. So `-e` without `-s` is an
error instead of a guess.

`-s` composes two hosts, `<slug>.api-se.<environment>.norce.tech` for the API
and `<slug>.<environment>.cdn-norce.tech` for images. That is how a storefront
is pointed at a client.

**`-a` and `-c` alone still start a working site**, for any application your
credentials reach. It is a shortcut for looking at one client after another
without looking up each slug, and it leaves the hosts as they are not meant to
be in a storefront:

- The API calls keep the host in `bff/.env`, and so the slug of whoever that
  file was written for. On the shared environments that host answers for
  another client's application too.
- For images the script asks the BFF which client owns the application and
  uses the shared media host with that client's id,
  `https://media.<environment>.cdn-norce.tech/<clientId>`, for that run. It
  overrides `productpage-vue/.env`.
- The badge flag groups in `bff/.env` are its application's, and the same ids
  are other groups in another one. When `-a` names another application than
  `bff/.env` does, the run shows no badges.

The script says so when it does this. If it cannot work the image host out, it
says that instead and the images stay with `productpage-vue/.env`.

**Naming a tenant or a host also selects live mode.** Asking for application 1234
and being served the Open Demo fixtures is never what was meant, so these
switches set `MOCK_DATA=false`. If the credentials are not in place, the BFF says
what is missing and stops rather than falling back to the fixtures.

**Checkout writes.** The basket and NCO endpoints create rows in whatever tenant
the BFF is pointed at, so the switch that changes tenant also decides where an
order attempt lands. Live mode says so at startup.

**`-Mock` is the opposite:** it serves the `/mockdata` fixtures whatever
`bff/.env` says, and pins the image host and the badge flag group to Norce Open
Demo's, where the fixtures come from. It cannot be combined with `-a`, `-s` or `-e`.

```powershell
.\run.ps1 -Mock
```


## Which environment to run against

The defaults point at Norce Open Demo on playground, which needs no setup of its
own. If you have your own playground or stage application, use that instead and
work with your own data — that is the expected way to do the exercises. No lesson
depends on a particular product or category existing, so any application you can
reach will do.

Open Demo is shared, and its contents change while you work. Treat what you see
there as an example, not as a fixture.


## Configuration

Copy the examples and fill in your credentials:

```bash
cp bff/.env.example bff/.env
cp productpage-vue/.env.example productpage-vue/.env
```

That is bash and PowerShell. cmd has no `cp`, and wants backslashes:

```bat
copy bff\.env.example bff\.env
copy productpage-vue\.env.example productpage-vue\.env
```

Both `.env` files are gitignored.

### BFF (`bff/.env`)

| Variable | Description | Default |
|---|---|---|
| `MOCK_DATA` | Serve the fixtures instead of calling Norce | see below |
| `API_BASE` | Norce API base URL — `<slug>.api-<region>.playground.norce.tech`, with your own slug | — **required** |
| `OAUTH_ID` | OAuth2 client ID | — **required** |
| `OAUTH_SECRET` | OAuth2 client secret | — **required** |
| `OAUTH_SCOPE` | OAuth scope | `playground` |
| `APPLICATION_ID` | Norce application ID — decides which tenant you reach | — **required** |
| `CATEGORY_SEED` | Root category the product list and filters are scoped to | — **required** |
| `BADGE_FLAG_GROUPS` | Flag groups, by id and separated by commas, whose flags the product page shows as badges | none: no badges |
| `IDENTITY_PATH` | Token endpoint path | `/identity/1.0/connect/token` |
| `PRODUCT_SERVICE` | Product service path | `/commerce/product/1.1` |
| `METADATA_SERVICE` | Metadata service path | `/commerce/metadata/1.1` |
| `SHOPPING_SERVICE` | Shopping service path | `/commerce/shopping/1.1` |
| `LOG_REQUESTS` | Log incoming BFF requests | `true` |
| `BASKET_COOKIE_SECRET` | Signs the cookie the BFF keeps the basket id in | a random one for each run |

The basket id never comes from the browser's address: Norce's basket ids are a
running number, so the BFF keeps the id in a cookie and signs it, and a cookie
it did not sign counts as no basket. With no `BASKET_COOKIE_SECRET` the BFF
makes a secret up when it starts and says so. That is enough to try the
storefront, and it means every basket is forgotten when the BFF restarts. Set
a long random value of your own to keep baskets across restarts; a deployed
storefront needs one per environment, shared by all its instances. Behind a
proxy that terminates HTTPS, also set Express's `trust proxy`: without it the
BFF sees plain HTTP and sends the cookie without `Secure`.

Mock mode is only ever entered on purpose, but "on purpose" has four sources
and they are easy to confuse:

- `bff/.env.example` ships with `MOCK_DATA=true`, so copying it gives you the
  fixtures until you change that line.
- With no `bff/.env` at all, `npm run dev` in the root and `run.ps1` set
  `MOCK_DATA=true` for that run and say so, which is what keeps a fresh clone
  working. `npm run dev` in `bff/` does not.
- `run.ps1 -Mock` sets it to `true` for that run, whatever `bff/.env` says.
- Naming a tenant or a host (`-a`, `-s`, `-e`) sets it to `false` instead.

What is gone is the fifth source: falling into mock mode because the
configuration was incomplete. If `MOCK_DATA` is not `true` and any of
`API_BASE`, `OAUTH_ID`, `OAUTH_SECRET`, `APPLICATION_ID` or `CATEGORY_SEED` is
missing, the BFF names what is absent and stops — it does not serve fixtures of
another tenant, which used to look like success.

Credentials do not have to be written into `.env`. The file supports variable
expansion, so it can point at environment variables that already exist on your
machine — handy when your secrets live in a shell profile or a secret manager
under different names:

```bash
OAUTH_ID="${MY_NORCE_CLIENT_ID}"
OAUTH_SECRET="${MY_NORCE_CLIENT_SECRET}"
```

Exporting `OAUTH_ID` and `OAUTH_SECRET` under those exact names works too,
since `dotenv` never overrides variables that are already set. Prefer the
expansion above over passing them on the command line: `run.ps1` launches the
BFF through `cmd.exe`, so anything you set only for one shell invocation does
not reach it.

`APPLICATION_ID` and `CATEGORY_SEED` deliberately have no defaults. They decide
which tenant and which slice of the catalogue the storefront shows, and a stale
default produces an empty shop rather than an error.

`BADGE_FLAG_GROUPS` has no default either. Flag groups are client data, and a
group can hold internal flags next to the campaign ones: on Norce Open Demo,
group 4 has "Exclude from Dynamic pricing SE" and "Sellable on Amazon". Which
groups are badges is the merchant's decision, so it is configuration, and the
BFF sends the product page only the flags in those groups. The example file has
Open Demo's group 1, "Campaigns and offers". A value that is not a list of ids
stops the BFF at startup. A `bff/.env` written before the setting existed has
no line for it, so that storefront shows no badges until one is added; the BFF
says so when it starts.

Checkout (NCO) variables, in the same file. The five marked **required** have
no default: a tenant-specific fallback would silently point you at the wrong
merchant or payment method, so the BFF warns at startup instead when they are
missing.

| Variable | Description | Default |
|---|---|---|
| `NCO_BASE` | NCO API base URL, the same host as `API_BASE` | — **required** |
| `NCO_TOKEN` | Static NCO Bearer token, provisioned by Norce for one merchant | — **required** |
| `NCO_MERCHANT` | NCO merchant identifier | — **required** |
| `NCO_CHANNEL` | NCO payment channel | — **required** |
| `NCO_PAYMENT_METHOD_ID` | Payment method set on the basket | — **required** |
| `NCO_DELIVERY_METHOD_ID` | Delivery method set on the basket | — (initiate may reject the order without it) |
| `NCO_NORCE_ADAPTER` | NCO Norce adapter path | `/checkout/norce-adapter` |
| `NCO_NONPSP_ADAPTER` | NCO non-PSP adapter path | `/checkout/nonpsp-adapter` |
| `NCO_ORDER_API` | NCO Order API path | `/checkout/order` |

**Norce Checkout has a token of its own.** The Commerce calls carry an OAuth
token that the BFF fetches with `OAUTH_ID` and `OAUTH_SECRET`. Norce Checkout
does not take that token: it uses a static Bearer token that Norce provisions
for one merchant, sent with the `x-merchant` and `x-channel` headers. Ask your
Norce contact for yours and put it in `NCO_TOKEN`. Without it the checkout
routes answer 503 and name it. The BFF used to send the Commerce token when
`NCO_TOKEN` was not set, which Norce Checkout answers with 401 on playground
too.

### Frontend (`productpage-vue/.env`)

| Variable | Description | Default |
|---|---|---|
| `VITE_MEDIA_CDN_HOST` | Media CDN host of the client, for image and file keys | — **required** |

Norce returns images and files as keys (GUIDs). Only an embedded file, a link
such as a YouTube address, has its address in `Path` instead, and no key; on
any other file `Path` is not an address. An address is the client's media host
followed by the key, and the host is named by the client's slug:

```
playground:  https://<client-slug>.playground.cdn-norce.tech/<fileKey>
stage:       https://<client-slug>.stage.cdn-norce.tech/<fileKey>
production:  https://<client-slug>.cdn-norce.tech/<fileKey>
```

Norce Admin can show another address for the same media,
`media.<environment>.cdn-norce.tech/<clientId>/`, which is what a client is set
up with by default. Use the slug host whatever Admin shows: it is the form
Norce documents.

The example file carries Norce Open Demo's host,
`https://norce-open-demo.playground.cdn-norce.tech`. There is no default in
code, because the host names one client and cannot be worked out from
`APPLICATION_ID`: unset, no image has an address, and the browser console says
so. Point it at the wrong client and every product image 404s while everything
else looks fine.

An older `productpage-vue/.env` holds the shared host on its own,
`https://media.<environment>.cdn-norce.tech`, from when the client id was added
in code. The file is not in Git, so nothing updates it for you: replace the
value with your client's host. The browser console says so when it finds that
value.


## Mock Mode

With `MOCK_DATA=true` the BFF serves local data and no Norce credentials are
needed. A fresh clone runs this way: `npm run dev` in the root sets it when
there is no `bff/.env` (see [Configuration](#configuration)).

- **Product data** comes from the JSON fixtures in `/mockdata`.
- **The basket is real**, in the sense that it lives in memory in
  `bff/mockBasket.js`. Add, change quantity and remove all work, totals are
  recalculated, and the response mirrors the Shopping Service format — including
  two things worth noticing: basket rows return `Price: 0` (the charged price is
  `PriceDisplay` / `PriceDisplayIncVat`), and the basket contains a freight
  **fee row** alongside the rows the shopper added. `Type` on a row is its
  product's SKU type, not a kind of row: `productpage-vue/src/lib/basketRows.ts`
  decides which rows are which.
- **The NCO checkout steps** are served from the `checkout-*.json` fixtures.
  They return canned responses, so the payment flow can be walked through, but
  no order is created. Exercising NCO for real needs live credentials.

`mockdata/basket.json` is kept as reference documentation of a real `GetBasket`
response; it is no longer served directly.

## BFF Endpoints

### Product endpoints (same as storefront)

| Endpoint | Norce API | Mock file |
|---|---|---|
| `GET /api/products` | `ListProducts2` | `productlist.json` |
| `GET /api/productfilters` | `ListProductFilters2` | `productfilters.json` |
| `GET /api/productpage/:uniqueName` | `GetProductByUniqueName`, `ListPromotionsByProductUniqueName` and `ListFlags` in parallel, then `ListProductRelations` | the four below |
| `GET /api/product/:uniqueName` | `GetProductByUniqueName` | `products/<culture>/<uniqueName>.json`, else `product.json` |
| `GET /api/relations/:productId` | `ListProductRelations` | `relations.json` |
| `GET /api/promos/:uniqueName` | `ListPromotionsByProductUniqueName` | `promos/<culture>/<uniqueName>.json` of the product served, else `[]` |
| `GET /api/flags` | `ListFlags` | `flags.json` |
| `GET /api/uniquename/:productId` | `GetProduct` | `products/<culture>/<uniqueName>.json`, else `product.json` |
| `GET /api/application` | `GetApplication` (Metadata) | `cultures.json` |

`/api/productpage` is what the product page calls. It returns
`{ product, promotions, relations, flags, errors }`: only the product decides
whether there is a page, so a failed promotions, relations or flags call becomes
an empty list and an entry in `errors` rather than a failed request. The four
single-call routes below it make the same Norce calls one at a time; the
frontend no longer uses them, and they stay while the lessons still point at
them.

`/api/uniquename/:productId` returns `{ uniqueName }`, the product's unique name
in the requested culture. Unique names are per culture, and
`GetProductByUniqueName` finds a name only in its own culture or when it is the
product's default name, so a language switch on the product page cannot ask for
the same name again. It asks for the new name by `Id`, which is the same in
every culture, and moves there. Page loads still go by unique name.

In mock mode the product comes from `mockdata/products/<culture>/<uniqueName>.json`:
what `GetProductByUniqueName` answered for that name in that culture. Two
Norce Open Demo products with variants are captured, the softshell jacket and
the chainsaw, by their shared names and by each variant's own name, so the
variant picker, variant addresses and the language switch work without
credentials, and a variant's address gets that variant's `PartNo` at the root
as it does live. A name from the other culture or an `Id` finds the product's
capture by its shared name; a request without a culture gets the primary
culture. Any other name or `Id` gets `product.json`, the Trejon Flexitrac,
which has no variants. `bff/mockProducts.js` does the choosing. Promotions are
captured the same way, in `mockdata/promos/<culture>/<uniqueName>.json`, and
follow the product: a page gets the promotions of the product it shows, and a
product without a capture has none. Flags and relations are one capture each,
the same for every product. The requests that refresh all of these are in
`fetchdata/fetch.http`.

**Mock mode does not filter.** `/api/products` returns `productlist.json`
whatever the query, so the brand, price and attribute filters from
`productfilters.json` show, and selecting one leaves the grid as it is.
Filtering needs Norce.

`/api/application` returns `{ Id, Name, Url, ClientId, ClientName, Cultures,
PrimaryCulture, Currency }`. It used to be `/api/cultures` and threw away everything but
the culture list — including `Name`, which is the storefront's own title and is
what the header shows. `PrimaryCulture` is what `GetApplication` calls
`Cultures.Default`; an address without a culture is sent there. `Currency` is
`Currencies.Default`, the currency every product price is in: the BFF names no
`currencyId`, and Norce then prices in the application's default currency.

### Basket endpoints

Only `PartNo` and `Quantity` are accepted from the browser. Prices are never
read from the request body — the price list decides the price, server side.
Nor is the basket id: the BFF keeps it in a cookie it signs, see
`BASKET_COOKIE_SECRET` above.

| Endpoint | Norce API | Mock mode |
|---|---|---|
| `GET /api/basket` | `GetBasket` | in-memory basket |
| `POST /api/basket` | `CreateBasket` | in-memory basket |
| `DELETE /api/basket` | none: the BFF forgets the basket | none |
| `POST /api/basket/items` | `InsertBasketItem` | in-memory basket |
| `PUT /api/basket/items/:itemId` | `UpdateBasketItem` | in-memory basket |
| `DELETE /api/basket/items/:lineNo` | `DeleteBasketItem` | in-memory basket |

### Checkout endpoints (NCO)

| Endpoint | NCO API | Mock file |
|---|---|---|
| `POST /api/checkout/initiate` | Initiate checkout order | `checkout-initiate.json` |
| `POST /api/checkout/nonpsp/.../payments` | Create non-PSP payment | `checkout-payment.json` |
| `PUT /api/checkout/nonpsp/.../payments/:id` | Update non-PSP payment | `checkout-payment.json` |
| `POST /api/checkout/nonpsp/.../complete` | Complete payment | `checkout-complete.json` |
| `PUT /api/checkout/orders/:id/customer/billing` | Update billing | `checkout-billing.json` |
| `PUT /api/checkout/orders/:id/customer/shipping` | Update shipping | `checkout-shipping.json` |

`/api/checkout/initiate` takes nothing from the browser but the culture, in
the query. The basket is the one in the BFF's cookie, and the BFF reads it from
Norce and builds the NCO order request itself: `cartReference` and `currency`
come from the basket. The Norce adapter reads `priceListSeed` and `country`
from that request too, so passing the browser's body on would let the browser
choose the price list its order is priced by.

When the payment is completed, the BFF forgets the basket. Nothing in Norce is
deleted, since a placed order's basket cannot be changed; the next add creates
a new basket.


## What the sample simplifies

The BFF is kept small enough to read in one sitting, and that costs four
shortcuts a production storefront should not take:

- **No entity mapping.** Norce's objects reach the browser as they are; only
  `GetApplication` is trimmed, and the cost fields below are taken out. A real
  storefront maps each answer to the subset its pages use, and caches the
  mapped object.
- **One cache, one retention.** Everything sits in one in-process cache for an
  hour. A real storefront caches in groups — master data such as flags and
  cultures for about a day, product data for about an hour, prices and stock for
  minutes — and usually in a shared store such as Redis.
- **One root category, no category navigation.** The catalogue is scoped to
  `CATEGORY_SEED` from `bff/.env`. A real storefront builds its navigation from
  the category tree.
- **Cache keys without customer or price list.** There is no customer pricing,
  so the keys carry only what varies here, such as the product and the
  culture. A real storefront with customer prices puts the price list in every
  key it caches a price under.

The Storefront Architecture module explains each of these.

**One more, in the basket: a row is not checked against the basket it was
shown in.** Two tabs of the storefront share the basket cookie. If one starts
a new basket while the other still shows the old one, a remove in the old tab
is sent with a line number from the old basket and lands on the new. The page
reads the basket again when its tab comes back into view, which covers
switching tabs but not two windows side by side. A real storefront sends which
basket the page was showing along with every change, as a condition and never
as the way to pick the basket, and its backend refuses the change when that is
no longer the shopper's basket.

**What the BFF does take out: cost.** Norce returns what an item costs
the merchant next to what it sells for. On a product, `CostPurchase` and
`CostUnit` are "included for margin calculations", and every variant carries
its own pair; a basket row has the same two as `Cost` and `CostUnit`. Passed
through, they would put the purchase cost in every visitor's browser, so the
BFF strips them: `withoutCosts` from the product and its variants, in mock mode
too, and `basketWithoutCosts` from each basket row. The product list,
relations, promotions and flags carry no cost fields. A storefront that maps
its entities gets this for free, by never mapping the costs in.


## Demo theme (not part of the lessons)

The demo can take a brand colour, an accent colour, a logo font and a logo from
a hidden product in the PIM, so that one codebase looks different per tenant.
That is demo plumbing, not an example to follow: in a real storefront, brand
styling belongs in the frontend code or in a CMS, not in a product.

It lives beside the lesson code and nothing depends on it — `bff/theme.js`
(`GET /api/theme`), `useTheme.ts` and `BrandMark.vue`. Without a theme product
the storefront shows its default style, so it can be ignored while following
the course. How the product is set up is described at the top of
`bff/theme.js`.


## Branches

One branch per course:

- **`main`** — the full demo: products, filtering, product detail, basket, NCO
  and non-PSP payment. Used in the upcoming Checkout course. This is the
  default branch, so a plain clone gives you the checkout demo.
- **`storefront`** — products, filtering, product detail, multi-language and the
  basket, with no checkout code. Used in *Storefront Development*.

The basket sits on `storefront` because the Storefront course ends there —
*Basket and Customers* is its last module. This branch picks up from that point.

For the storefront course:

```bash
git clone https://github.com/NorceTech/norce-product-vue.git
cd norce-product-vue
git checkout storefront
```


## Maintenance

Maintained by the Norce Academy team as follow-along code for the Norce Academy
developer courses. The course lessons link to specific branches and tags, so changes
that move code between branches are coordinated with the lesson content rather
than made in passing.

For questions about the course itself, use the feedback button in Norce Academy.


## License

MIT — see [LICENSE](LICENSE).

Norce also publishes `Storm.Sample.Storefront`, a .NET sample storefront, which
is the reference for partners working on that stack. This repository is the one
the Academy courses follow, because it matches what the lessons teach.
