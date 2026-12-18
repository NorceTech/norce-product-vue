# Theme

Part of `AGENTS.md`: its rules apply here too, and these bind like them. Read this before you change
`bff/theme.js`, `useTheme.ts`, `BrandMark.vue` or the theme product in Norce. What the theme may
and may not touch is under Key Conventions in `AGENTS.md`.

The theme product is brand colour, logo font and logo from a hidden product (`npv-theme-<applicationId>`, status 4, locked, no price, in a category of its own outside `CATEGORY_SEED` with the `theme_*` parametrics linked), fetched with `GetProductByPartNo` and `statusSeed=4,5`. `GetApplication` does not return the application's Description, which is why it is not used. Parametrics are keyed on `Code` and read from `Value2`; everything is validated and whitelisted, and no theme means the default style. The theme is read without culture unless the product sets `theme_per_culture`.
