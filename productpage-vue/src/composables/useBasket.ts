import { ref, computed, watch } from 'vue'
import api from '@/services/api'
import { useCulture } from '@/composables/useCulture'
import { isFeeRow, isShopperRow, shopperQuantity } from '@/lib/basketRows'
import type { Basket, BasketItem } from '@/types'

// Which basket is the shopper's is not kept here. The BFF keeps the basket id in
// a cookie it signs, and no call below names a basket: a Norce basket id is a
// running number, so an id the browser could send is an id it could change to
// someone else's. This module holds only what the BFF last answered.
const basket = ref<Basket | null>(null)
const isLoading = ref(false)
const error = ref<string | null>(null)
const isDrawerOpen = ref(false)
let isInitialized = false

/**
 * Basket calls run one at a time.
 *
 * Two quick adds on an empty basket would otherwise both find no basket, and
 * each create one: two baskets in Norce, one of them forgotten. And every
 * answer is the whole basket, so with two calls in flight the one that answers
 * last decides what the drawer shows, whichever was sent last.
 *
 * It is not about line numbers. Norce does not renumber LineNo when a row is
 * removed: the other rows keep theirs, and a new row gets the highest number
 * plus one.
 *
 * isLoading is still exported, and the drawer disables its controls on it. That
 * is the visible half; this is the half that holds even when a click slips
 * through.
 */
let pending: Promise<unknown> = Promise.resolve()

function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = pending.then(operation, operation)
  // Never leave a rejected promise as the tail, or every later call inherits it.
  pending = result.catch(() => undefined)
  return result
}

// The BFF answers null when this browser has no basket: none yet, or one that
// has become an order.
async function loadBasket() {
  isLoading.value = true
  error.value = null
  try {
    const response = await api.getBasket()
    basket.value = response.data ?? null
    return basket.value
  } catch (err: any) {
    error.value = err?.message ?? 'Failed to load basket'
    return null
  } finally {
    isLoading.value = false
  }
}

async function createBasket(initialItems?: BasketItem[]) {
  isLoading.value = true
  error.value = null
  try {
    const response = await api.createBasket(initialItems?.length ? { items: initialItems } : {})
    basket.value = response.data
    return response.data
  } catch (err: any) {
    error.value = err?.message ?? 'Failed to create basket'
    return null
  } finally {
    isLoading.value = false
  }
}

// Only PartNo and Quantity are sent to the server. The price list decides the
// price, server side - a browser must never be able to state what something
// costs, or which price list it is on. The BFF enforces the same whitelist in
// toBasketItem(), and sets the rest of the basket's context itself. The culture
// travels in the query, added to every call in services/api.ts.
function buildItemPayload(item: BasketItem) {
  return {
    PartNo: item.PartNo,
    Quantity: item.Quantity,
  }
}

/**
 * Re-read the basket after a failed mutation.
 *
 * A timeout aborts our wait, not the server's work: the row may well have been
 * added. Reporting a bare failure invites a retry that adds it a second time.
 * Reading the basket back means the page shows what is actually there, and the
 * error says the last action's outcome is unknown rather than that it failed.
 *
 * Not a guarantee. A mutation still in flight server-side will not be in this
 * response either - but a stale read is recoverable and a duplicated order line
 * is not.
 */
async function reconcileAfterFailure() {
  try {
    const response = await api.getBasket()
    basket.value = response.data ?? null
  } catch {
    // Leave the last known basket in place; the error from the mutation stands.
  }
}

// The first item creates the basket: CreateBasket takes its rows along.
async function addToNewBasket(item: BasketItem) {
  const created = await createBasket([buildItemPayload(item)])
  if (created) isDrawerOpen.value = true
  return created
}

async function addItem(item: BasketItem) {
  if (!item?.PartNo) return null

  if (!basket.value?.Id) return addToNewBasket(item)

  isLoading.value = true
  error.value = null
  try {
    const response = await api.addBasketItem(buildItemPayload(item))
    basket.value = response.data
    isDrawerOpen.value = true
    return response.data
  } catch (err: any) {
    // 404 is the BFF saying this browser has no basket, while the page still
    // showed one: the cookie ran out, or the BFF restarted without a
    // BASKET_COOKIE_SECRET. The item goes into a new basket instead.
    if (err?.response?.status === 404) {
      basket.value = null
      return await addToNewBasket(item)
    }
    error.value = err?.message ?? 'Failed to add item'
    await reconcileAfterFailure()
    return null
  } finally {
    isLoading.value = false
  }
}

async function updateItemQuantity(item: BasketItem, quantity: number) {
  if (!basket.value?.Id || !item?.Id) return null

  const nextQuantity = Math.max(1, Math.min(9999, Math.floor(quantity)))
  isLoading.value = true
  error.value = null

  try {
    // PartNo goes along with the new quantity: Norce rejects an update without
    // it, although the row is the one the Id names.
    const response = await api.updateBasketItem(
      item.Id,
      buildItemPayload({ ...item, Quantity: nextQuantity })
    )
    basket.value = response.data
    return response.data
  } catch (err: any) {
    error.value = err?.message ?? 'Failed to update item'
    await reconcileAfterFailure()
    return null
  } finally {
    isLoading.value = false
  }
}

async function removeItem(item: BasketItem) {
  if (!basket.value?.Id || item?.LineNo == null) return null

  isLoading.value = true
  error.value = null

  try {
    const response = await api.deleteBasketItem(item.LineNo)
    basket.value = response.data
    return response.data
  } catch (err: any) {
    error.value = err?.message ?? 'Failed to remove item'
    await reconcileAfterFailure()
    return null
  } finally {
    isLoading.value = false
  }
}

function openDrawer() {
  isDrawerOpen.value = true
}

function closeDrawer() {
  isDrawerOpen.value = false
}

function toggleDrawer() {
  isDrawerOpen.value = !isDrawerOpen.value
}

async function restoreBasket() {
  if (isInitialized) return
  isInitialized = true
  await loadBasket()
}

// Basket rows carry names and amounts the server rendered in the culture they
// were fetched in. Nothing refetched them when the culture changed, so the drawer
// kept the old language until some unrelated mutation happened to refresh it -
// and a culture that was invalid at startup was never retried after App.vue
// corrected it. Registered once, at module level, the same way useCulture does.
// The first culture is not a switch: the router sets it from the address at
// startup, and App.vue restores the basket in that culture anyway.
watch(useCulture().culture, (newCulture, oldCulture) => {
  if (!oldCulture) return
  // Queued like every other basket call, and it names no basket: the BFF reads
  // the one this browser has when the call gets there, so a basket created by
  // an add that was queued ahead of it is the one that comes back.
  serialize(loadBasket)
})

// Another tab of the storefront shares the cookie, so it can start a new basket
// while this one still shows the old - and a remove here would then be sent
// with a line number from the old basket and land on the new. Reading the
// basket again when this tab comes back into view keeps the rows on screen
// those of the basket the BFF will act on. Two windows side by side are not
// covered: see "What the sample simplifies" in the README.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') serialize(loadBasket)
})

// Not every basket row is something the shopper picked, and Type does not say
// which: it is the product's SKU type. The rules are in lib/basketRows.ts.

/**
 * The rows the shopper put in the basket: products, but also services,
 * downloads and packages. Whether a row can be changed is canChange(), not
 * being in this list; a package's contents are under it, from childrenOf().
 */
const productItems = computed(() => basket.value?.Items?.filter(isShopperRow) ?? [])

/** Freight and fees, which Norce adds and removes itself. Shown, never changed. */
const feeItems = computed(() => basket.value?.Items?.filter(isFeeRow) ?? [])

// The rows the shopper chose. Counting every row makes the cart badge say 2 when
// the customer added one article and Norce added a freight row, and 4 for one
// package of three pieces.
const itemCount = computed(() => shopperQuantity(basket.value?.Items ?? []))

/**
 * Unit price for a basket row.
 *
 * The Shopping Service returns Price: 0 on basket rows - the price actually
 * charged is PriceDisplay (ex VAT) / PriceDisplayIncVat (inc VAT), and
 * PriceOriginal holds the pre-promotion price. Do not go looking for
 * UnitPrice/RowTotal fields; they are not part of this response.
 */
function resolveUnitPrice(item: BasketItem, includeVat = false) {
  if (!item) return 0

  const display = includeVat ? item.PriceDisplayIncVat : item.PriceDisplay
  if (typeof display === 'number') return display

  const original = includeVat ? item.PriceOriginalIncVat : item.PriceOriginal
  return typeof original === 'number' ? original : 0
}

// Fall back to summing rows only if Summary is missing. The shopper's rows only,
// to match Summary.Items - the drawer lists each fee on its own line, so counting
// fees here would show them twice, and a package's price is on its own row.
function sumProductRows(includeVat: boolean) {
  return productItems.value.reduce(
    (sum, item) => sum + resolveUnitPrice(item, includeVat) * (item?.Quantity ?? 0),
    0
  )
}

// Summary.Items, not Summary.Total. Total includes freight and fees, so labelling
// it "Subtotal" made the drawer show the order total under the wrong word as soon
// as there was any freight - and the fees were already listed separately above it.
const subtotal = computed(() => basket.value?.Summary?.Items?.Amount ?? sumProductRows(false))
const subtotalIncVat = computed(
  () => basket.value?.Summary?.Items?.AmountIncVat ?? sumProductRows(true)
)

/**
 * Starts over: the BFF forgets the basket, and the next add creates a new one
 * with CreateBasket.
 *
 * The rows are not deleted. Emptying a basket row by row to get an empty one is
 * the wrong tool: a call per row, any of which can fail halfway, and no way to
 * do it at all once the basket has become an order. The old basket stays in
 * Norce as it was.
 */
async function startNewBasket() {
  isLoading.value = true
  error.value = null

  try {
    await api.forgetBasket()
    basket.value = null
  } catch (err: any) {
    error.value = err?.message ?? 'Failed to start a new basket'
  } finally {
    isLoading.value = false
  }
}

export function useBasket() {
  return {
    basket,
    isLoading,
    error,
    isDrawerOpen,
    itemCount,
    productItems,
    feeItems,
    subtotal,
    subtotalIncVat,
    resolveUnitPrice,
    // Serialized at the boundary, not inside: addItem calls createBasket when the
    // basket does not exist yet, and wrapping both would deadlock on itself.
    startNewBasket: () => serialize(startNewBasket),
    loadBasket: () => serialize(loadBasket),
    createBasket: (initialItems?: BasketItem[]) => serialize(() => createBasket(initialItems)),
    addItem: (item: BasketItem) => serialize(() => addItem(item)),
    updateItemQuantity: (item: BasketItem, quantity: number) =>
      serialize(() => updateItemQuantity(item, quantity)),
    removeItem: (item: BasketItem) => serialize(() => removeItem(item)),
    openDrawer,
    closeDrawer,
    toggleDrawer,
    // Queued like the mutations. Un-awaiting it in App.vue let an add start
    // while the restore was still in flight: the add saw no basket, created a
    // second one, and whichever response landed last overwrote the other.
    restoreBasket: () => serialize(restoreBasket),
  }
}
