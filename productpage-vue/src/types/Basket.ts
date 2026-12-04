// Basket types as the Norce Shopping Service actually returns them.
// Refreshed from a real GetBasket response - see mockdata/basket.json.

/** Money bucket used throughout Basket.Summary. */
export interface BasketAmount {
  Amount: number
  Vat: number
  AmountIncVat: number
}

export interface BasketSummary {
  Items?: BasketAmount
  /** Norce's own spelling of the freight bucket - not a typo on our side. */
  Freigt?: BasketAmount
  Fees?: BasketAmount
  Total?: BasketAmount
}

export interface BasketItem {
  Id?: number
  LineNo?: number
  ProductId?: number | null
  PartNo: string
  Name?: string
  UniqueName?: string | null
  Quantity: number
  /** The row this one belongs to: a package, for its contents, or the row a promotion added it for. */
  ParentLineNo?: number | null
  /**
   * The SKU type of the row's product (ListSkuTypes), not a kind of row: a
   * service or a package is something the shopper chose too. Freight (3),
   * invoice fee (9) and sales tax (35) are rows Norce maintains itself. Never
   * assume Items only holds what the customer picked - see lib/basketRows.ts.
   */
  Type?: number
  /** Whether Norce accepts a change to this row. A package's contents say true. */
  IsEditable?: boolean
  /**
   * Careful: the Shopping Service returns Price: 0 on basket rows. The price
   * that is actually charged is PriceDisplay (ex VAT) / PriceDisplayIncVat
   * (inc VAT). PriceOriginal is the price before promotions, i.e. the one you
   * show struck through.
   */
  Price?: number
  PriceDisplay?: number
  PriceDisplayIncVat?: number
  PriceOriginal?: number
  PriceOriginalIncVat?: number
  VatRate?: number
  PriceListId?: number | null
  UOM?: string
  ImageKey?: string | null
}

export interface Basket {
  Id: number
  CurrencyCode?: string
  IsEditable?: boolean
  Items: BasketItem[]
  Summary?: BasketSummary
}
