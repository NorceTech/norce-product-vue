# Product List

Part of `AGENTS.md`: its rules apply here too, and these bind like them. Read this before you change
the list routes, `ProductListView.vue` or a filter.

The product list routes, `/api/products` and `/api/productfilters`, build their query in
`listParams()`: the culture, `filter` and `searchString` from the browser, by name, and the rest from
the BFF. They used to pass the whole query string on, so `pricelistSeed=22` in the address listed a
member price list's prices and price facet (PEX-915). One of the three given twice or as an object
(`filter[a]=1`) gets 400, in mock mode too: dropped instead, the filter would vanish and the whole
category would be listed. The query is the cache key as well, so a parameter that is not passed on
cannot add a cache entry either.

- **Norce filter format** — `key1|val1,val2;key2|val3` (semicolon-separated groups, pipe-separated key/values, comma-separated multi-values). `parf` is the exception: its values join with `*` (AND between parametrics, OR within one), and its tokens are `L<pid>_<valueId>`, `M<pid>_<valueId>` or `V<pid>_<from>-<to>`.
- **The price filter includes both ends** — `prcf|true_<from>-<to>` matches `from <= price <= to`. The slider works in whole numbers, so `ProductListView` widens Norce's bounds to whole numbers (floor and ceil) instead of adding to the upper end.
- **`RangeSlider.vue`** — shared two-handle slider used by the price filter and every numeric parametric, so they stay consistent. It owns the step-to-value mapping, including the logarithmic one for very wide spans.
