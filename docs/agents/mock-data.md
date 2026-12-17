# Mock Data

Part of `AGENTS.md`: its rules apply here too, and these bind like them. Read this before you change
`mockdata/`, `bff/mockProducts.js` or `fetchdata/`.

## Updating Mock Data

Use the HTTP files in `fetchdata/` (e.g. via VS Code REST Client) to refresh `/mockdata` JSON files from a live Norce environment. Keep mock data structure aligned with real API responses.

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
