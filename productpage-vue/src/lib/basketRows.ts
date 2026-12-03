/**
 * Which basket rows are which: what the shopper put in the basket, what hangs
 * off one of those, and what Norce adds by itself.
 *
 * A row's Type is the SKU type of its product (ListSkuTypes), not a row kind.
 * A service, a download or a package is something the shopper picked as much as
 * an ordinary article is, so "Type 1 is a product, anything else is a fee" put
 * them among the fees: no controls, and not counted (PEX-905).
 *
 * The rules, in the order they apply:
 *
 * - A fee row is one of the SKU types Norce itself sums as freight and fees in
 *   the basket's Summary: 3 Freight (Summary.Freigt), 9 Invoice and 35 SalesTax
 *   (Summary.Fees). Norce adds and removes those rows; they are shown, never
 *   changed.
 * - A row with a ParentLineNo belongs to the row with that LineNo: a package's
 *   contents, or a product a promotion added. It is shown under that row and
 *   not counted. A package's contents come back IsEditable true, so ParentLineNo
 *   is the field that tells them apart. DeleteBasketItem on the parent takes
 *   them along.
 * - Every other row is one the shopper chose, and the cart badge counts it.
 * - Quantity and remove are offered on such a row only when IsEditable is true.
 *   Norce answers BasketItemNotEditable to an update of any other row. It is
 *   false where a promotion has split a row in two, and on a row a promotion
 *   added.
 */

export interface BasketRowLike {
  LineNo?: number
  ParentLineNo?: number | null
  Type?: number
  IsEditable?: boolean
  Quantity: number
}

// SKU types, as Norce's ListSkuTypes numbers them. Only the ones Norce counts
// as freight or fees in a basket's Summary.
const FREIGHT = 3
const INVOICE = 9
const SALES_TAX = 35
const FEE_TYPES = [FREIGHT, INVOICE, SALES_TAX]

export function isFeeRow(row: BasketRowLike): boolean {
  return row.Type !== undefined && FEE_TYPES.includes(row.Type)
}

export function isChildRow(row: BasketRowLike): boolean {
  return row.ParentLineNo != null
}

/** A row the shopper put in the basket: not a fee, and not part of another row. */
export function isShopperRow(row: BasketRowLike): boolean {
  return !isFeeRow(row) && !isChildRow(row)
}

/** Whether the drawer may offer quantity and remove on this row. */
export function canChange(row: BasketRowLike): boolean {
  return isShopperRow(row) && row.IsEditable === true
}

/** The rows that hang off this one, in the order Norce lists them. */
export function childrenOf<T extends BasketRowLike>(rows: T[], parent: BasketRowLike): T[] {
  if (parent.LineNo == null) return []
  return rows.filter((row) => row.ParentLineNo === parent.LineNo)
}

/** What the cart badge shows: the quantity of the rows the shopper chose. */
export function shopperQuantity(rows: BasketRowLike[]): number {
  return rows.filter(isShopperRow).reduce((sum, row) => sum + (row.Quantity ?? 0), 0)
}
