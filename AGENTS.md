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
- **Files that legitimately differ per branch** — the READMEs, and the parts of this file that describe checkout — are resolved in `main`'s favour during that merge. They still differ in content; `main` simply carries the later commit. The ancestry is about commits, not about files being identical. `docs/agents/checkout.md` exists only on `main`; the other files in `docs/agents/` are shared and stay identical on both branches.

Check the relationship with `git merge-base --is-ancestor storefront main`, which must succeed.

Dependency bumps follow the same rule. `.github/dependabot.yml` sends version updates to `storefront`, but GitHub always raises security updates against the default branch, `main`: make that bump on `storefront`, merge it forward, and close the Dependabot pull request.

## Read Before You Change

The rules for one area are in `docs/agents/`, and they bind like the rules in this file. Before you
change, add or review code in an area below, read its file in full; a task that crosses areas reads each.

- **BFF routes** - `docs/agents/bff-endpoints.md`: adding, changing or removing any route in `bff/index.js`. Has the endpoint table, the composition and timeouts of `/api/productpage`, the unused routes that stay because lessons name them, and `/api/application`.
- **Product list** - `docs/agents/product-list.md`: `/api/products`, `/api/productfilters`, `ProductListView.vue`, filters, `RangeSlider.vue`. The browser's query is never passed on whole: a forwarded `pricelistSeed` lists member prices.
- **Product page** - `docs/agents/product-page.md`: `ProductPage.vue`, `variantSelection.ts`, product addresses, `/api/uniquename`, the language switch (`LanguageSelector.vue`, `useCulture.ts`), flag badges (`BADGE_FLAG_GROUPS`, `/api/flags`). The page makes one call, composed in the BFF (`bff-endpoints.md`); buyable is `IsBuyable`, never `StatusId`. "The variant chips are pure functions" is there: a chip rule changes in that file and its test, never by ranking candidates in the page.
- **Basket** - `docs/agents/basket.md`: `/api/basket` routes, `mockBasket.js`, `useBasket.ts`, `basketRows.ts`, `CartDrawer.vue`. Price list, currency and basket id come from the BFF, never from the browser, and the cookie secret has no default. An error that escapes an async route stops the whole BFF.
- **Checkout** - `docs/agents/checkout.md`, after `basket.md`: `/api/checkout` routes, `CheckoutView.vue`, anything named `NCO_`. The NCO token and the Commerce token never stand in for each other, the browser's body is not passed on by `initiate`, and an id from the path goes through `ncoIdsFrom()`.
- **Media CDN** - `docs/agents/media-and-files.md`: image and file addresses, `cdnImg`, `fileUrl`, `VITE_MEDIA_CDN_HOST`, the gallery and PDFs. The client's slug host is the form to show; do not go back to building it from `Client.Id`.
- **Launchers** - `docs/agents/launchers.md`: `run.ps1`, `scripts/`, the root `package.json`, and any new or renamed environment variable. `BADGE_FLAG_GROUPS`, which they set and clear, is in `product-page.md`. `run.ps1 -a <id> -c <id>` alone and `npm run dev` on a fresh clone must both keep working.
- **Theme** - `docs/agents/theme.md`: `bff/theme.js`, `useTheme.ts`, `BrandMark.vue`, the theme product in Norce.
- **Mock data** - `docs/agents/mock-data.md`: `mockdata/`, `bff/mockProducts.js`, `fetchdata/`, and the mock branch of a route in `bff/index.js`. Fixtures are captured from Norce, not imitated in code.

A new rule for one area goes in that area's file. `checkout.md` exists only on `main`; the others are
worded identically on both branches, so they are changed on `storefront` and merged forward.

## Prices Never Come From the Browser

The basket endpoints take only `PartNo` and `Quantity` from the browser — see `toBasketItem()`.
Forwarding a client-supplied price to `InsertBasketItem` is a price manipulation hole, and the wrong
pattern to copy into a real storefront. `CreateBasket` defaults `PaymentMethodId` and
`DeliveryMethodId` from the NCO configuration here, because NCO's initiate rejects a basket without
a delivery method; on `storefront` it sets neither, since there is no checkout to satisfy.

## Key Conventions

- **Pedagogical code** — this is a training demo. Prefer clear, inline code over deep abstraction. Do not paper over an unclear API contract with a long fallback chain: find the right field and write down why.
- **Never send prices from the client** — basket calls carry `PartNo` and `Quantity` only. The BFF whitelists them in `toBasketItem()`. A browser-supplied price is a price manipulation hole and the wrong pattern for students to copy.
- **Price fields differ per service** — Product Service returns `Price` (ex VAT) and `PriceIncVat`. On a Shopping Service basket row the charged price is `PriceDisplay` / `PriceDisplayIncVat`, and `PriceOriginal` is the pre-promotion price. `Price` is not a price to show: it is a nullable snapshot taken when the basket is bought, and an open basket in Open Demo answers `0`.
- **Basket rows are not all products** — which are is decided in `src/lib/basketRows.ts`, described in `docs/agents/basket.md`. Use `productItems` / `feeItems` from `useBasket`, never raw `basket.Items`, for editable UI.
- **Money formatting** — use `formatMoney()` from `useHelpers`; the selected culture decides the format, never a hard-coded locale, and the currency is never hard-coded either. A product carries no currency: Norce prices it in the call's `currencyId`, and in the application's default currency when the call names none, as no call from this BFF does (`CallContext.CurrencyId` in commerce-service). So product prices use `Currency` from `/api/application`, provided as `currency` in `main.js`, and the basket its own `CurrencyCode`. `Product.CurrencyCode` does not exist; reading it gave SEK on every market.
- **Types are enforced** — `npm run typecheck` (`vue-tsc --noEmit`) must pass; `npm run build` runs it first.
- **`npm test` in `productpage-vue/`** runs the Vitest unit tests (`src/**/*.test.ts`). Only pure modules have them; there is no component test setup.
- **Costs never reach the browser** — products and baskets pass through unmapped, except the merchant's costs: `withoutCosts()` drops `CostPurchase` and `CostUnit` from a product and each of its variants, `basketWithoutCosts()` drops `Cost` and `CostUnit` from basket rows. A new route that returns a product or a basket goes through them.
- **CSS** — plain CSS in separate `.css` files imported by components, plus a global `style.css`.
- **TypeScript types** — interfaces live in `src/types/`. Basket types are in `Basket.ts`.
- **The culture lives in the address** — `/sv-SE/product/…`, the code exactly as `GetApplication` returns it. Unique names are per culture, so a product address only means something with its culture; kept in localStorage, a shared link, a bookmark or Back after a language switch found nothing. The router is the only writer of `useCulture`'s ref (`router.afterEach`), so the language selector navigates instead of setting it, and links to a named route keep the culture without passing it, because Vue Router fills a missing required param from the current address. An address without a culture (`/`, an old `/product/:uniqueName` or `/checkout`) goes to the application's primary culture, the same one Norce answers in when a call names none — that is the point being shown, so there is no browser-side memory of the last choice. A culture the application does not offer is moved to the primary culture in `App.vue`.
- **`/api/theme` is demo-only, not a pattern** — it lets one demo codebase look different per tenant without a CMS; a real storefront keeps brand styling in frontend code or a CMS, not in a hidden PIM product. Keep it beside the lesson code: the BFF part lives in `bff/theme.js` with one line in `index.js`, the frontend part in `useTheme.ts` and `BrandMark.vue`, and nothing else may depend on it. Every file carries a comment saying so.
- **Nothing tenant-specific in source** — `APPLICATION_ID`, `CATEGORY_SEED`, the slug in `API_BASE`, the NCO merchant/channel/payment method and the media CDN host are configuration, with no defaults in code. `categorySeed` used to be hard-coded as `5` in three places and `APPLICATION_ID` defaulted to NOD's `1042`, which made switching tenants a source edit. The one place that names a tenant is the launchers' fixture host (see **Media CDN**), because the fixtures are that tenant's.
- **The slug is the tenant's own** — in `API_BASE` and in the media host. Another slug can answer on the API, because the application id selects the application, but Norce traces calls by slug and a slug that is not yours can be turned off. So do not describe any slug as one that reaches most tenants, and do not give `run.ps1` a default for it. `bff/.env.example` carries Norce Open Demo's own slug, `norce-open-demo`, so that the example shows a client's own slug in use.
- **Mock mode is asked for, never fallen into** — `MOCK_DATA=true` and nothing else. `run.ps1 -Mock` sets it for one run whatever `bff/.env` says, and refuses to be combined with `-a`, `-s` or `-e`. Missing credentials are a startup error naming what is absent, because the old fallback served the Open Demo fixtures whenever `.env` was incomplete: a working storefront showing the wrong tenant, which reads as success. `run.ps1` sets `MOCK_DATA=false` when `-a`, `-s` or `-e` names a tenant or host, and it has to be the script that does it — by the time `index.js` reads `process.env`, a value from the command line and one from `bff/.env` are indistinguishable.
- **Checkout writes** — the basket and NCO endpoints create rows in whatever tenant the BFF is pointed at. The switch that changes tenant also decides where those rows land, which is why live mode says so at startup.
- **A 5xx from the BFF does not mean the BFF is down** — it answered; an upstream Norce call failed. Only a missing response means unreachable.
- **Names can carry HTML entities** — Norce returns text as it is stored, and Norce Open Demo has a product named `…13&quot;`. Show product names through `decodeEntities()` in `useHelpers`; `ProductCard` and `getAlt` already do. Vue escapes `{{ }}`, so without it the entity shows as written.
- **`ProductCard.vue`** — reuse for any product grid. Extend with props rather than duplicating.
- **`RouterView` is keyed on the page, not the culture** — the path without its culture segment. Another product is another page, so it is built from scratch; keyed on culture alone, a related-product link changed the URL and nothing else. A language switch keeps the view, so every view that shows culture-specific data watches the culture itself. A new view must do the same, or it keeps the old language. `ProductPage` takes the culture as a prop and watches that: only a living page on the same unique name sees it change, so Back to the product in another language is a new page rather than a switch.
- **`useBasket.ts`** — composable managing basket state and all basket API calls. It holds no basket id: the BFF keeps it in a signed cookie. `startNewBasket()` asks the BFF to forget the basket and deletes nothing in Norce, and the checkout forgets it through the BFF once the order is placed.
- **Translations** — all user-facing strings use `vue-i18n` keys in `src/locales/en.json` and `sv.json`.
