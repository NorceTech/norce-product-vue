# Product Page

Part of `AGENTS.md`: its rules apply here too, and these bind like them. Read this before you change
`ProductPage.vue`, `variantSelection.ts`, product addresses, `/api/uniquename` or flag badges.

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

- **Which flags are badges is configuration** — `BADGE_FLAG_GROUPS` in `bff/.env`, flag group ids, no default: unset, no flag is a badge. Flag groups are client data (`ProductFlag.GroupId`: "client specific"), and a group can hold internal flags next to the campaign ones; `showFlag` used to hard-code Open Demo's groups 1 and 4, and group 4 holds "Exclude from Dynamic pricing SE". `/api/productpage` filters the flag list to those groups, so a flag that is not a badge never reaches the browser, and the page shows the ones in the product's `FlagIdSeed`. The filter sits after the product check, inside the gap the lesson's quote of that handler already marks, so the quoted lines are unchanged. `/api/flags` still returns `ListFlags` whole, as the lessons describe it. The launchers set Open Demo's group 1 wherever they set the fixtures' media host, and `run.ps1 -a` with another application than `bff/.env`'s sets it to a space, which reads as none: the groups in `bff/.env` are that application's.
