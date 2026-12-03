import { describe, expect, it } from 'vitest'
import {
  canChange, childrenOf, isChildRow, isFeeRow, isShopperRow, shopperQuantity, type BasketRowLike,
} from './basketRows'

type Row = BasketRowLike & { PartNo: string }

// A row as GetBasket answers it: top level and editable unless told otherwise.
function row(partNo: string, lineNo: number, type: number, extra: Partial<Row> = {}): Row {
  return { PartNo: partNo, LineNo: lineNo, ParentLineNo: null, Type: type, IsEditable: true, Quantity: 1, ...extra }
}

// SKU types as Norce numbers them (ListSkuTypes).
const ERP_STANDARD = 1
const FREIGHT = 3
const DOWNLOAD = 7
const INVOICE = 9
const SERVICE = 11
const STANDARD = 14
const SALES_TAX = 35
const MANAGED_STRUCTURE = 37
const MANAGED_ERP_PACKAGE = 38

// The basket from PEX-905: a service, and a package with three pieces in two
// rows (playground 1417's SLASK-A), plus the freight row Norce adds. The
// children come back editable, as Norce sends them.
const basket: Row[] = [
  row('SERVICE-1', 1, SERVICE),
  row('SLASK-A', 2, MANAGED_ERP_PACKAGE),
  row('SLASK-F', 3, ERP_STANDARD, { ParentLineNo: 2 }),
  row('SLASK-G', 4, ERP_STANDARD, { ParentLineNo: 2, Quantity: 2 }),
  row('FREIGHT', 5, FREIGHT, { IsEditable: false }),
]
const byPartNo = (partNo: string) => basket.find((r) => r.PartNo === partNo)!

describe('isFeeRow', () => {
  it('is the SKU types Norce sums as freight and fees: 3, 9 and 35', () => {
    expect(isFeeRow(row('F', 1, FREIGHT))).toBe(true)
    expect(isFeeRow(row('I', 1, INVOICE))).toBe(true)
    expect(isFeeRow(row('T', 1, SALES_TAX))).toBe(true)
  })

  it('is not a service, a download, a package or any other product type', () => {
    for (const type of [ERP_STANDARD, STANDARD, DOWNLOAD, SERVICE, MANAGED_STRUCTURE, MANAGED_ERP_PACKAGE]) {
      expect(isFeeRow(row('P', 1, type)), `type ${type}`).toBe(false)
    }
  })

  it('is not a row without a Type', () => {
    expect(isFeeRow({ Quantity: 1 })).toBe(false)
  })
})

describe('isChildRow', () => {
  it('is a row with a ParentLineNo, whatever its type and IsEditable', () => {
    expect(isChildRow(byPartNo('SLASK-F'))).toBe(true)
    expect(isChildRow(row('GIFT', 9, STANDARD, { ParentLineNo: 1, IsEditable: false }))).toBe(true)
  })

  it('is not a top-level row, with ParentLineNo null or missing', () => {
    expect(isChildRow(byPartNo('SLASK-A'))).toBe(false)
    expect(isChildRow({ Quantity: 1 })).toBe(false)
  })

  it('is a child of line 0 too', () => {
    expect(isChildRow(row('C', 1, STANDARD, { ParentLineNo: 0 }))).toBe(true)
  })
})

describe('isShopperRow', () => {
  it('is the service and the package, not their contents or the freight', () => {
    expect(basket.filter(isShopperRow).map((r) => r.PartNo)).toEqual(['SERVICE-1', 'SLASK-A'])
  })
})

describe('canChange', () => {
  it('is a shopper row that Norce marks editable', () => {
    expect(canChange(byPartNo('SERVICE-1'))).toBe(true)
    expect(canChange(byPartNo('SLASK-A'))).toBe(true)
  })

  it('is not a shopper row Norce marks not editable, such as half of a split row', () => {
    expect(canChange(row('SPLIT', 6, STANDARD, { IsEditable: false }))).toBe(false)
  })

  it('is not a row without IsEditable', () => {
    expect(canChange({ LineNo: 1, Type: STANDARD, Quantity: 1 })).toBe(false)
  })

  it("is not a package's contents, although Norce marks them editable", () => {
    expect(canChange(byPartNo('SLASK-F'))).toBe(false)
    expect(canChange(byPartNo('SLASK-G'))).toBe(false)
  })

  it('is not a fee row, even one marked editable', () => {
    expect(canChange(row('F', 1, FREIGHT))).toBe(false)
  })
})

describe('childrenOf', () => {
  it("is the rows whose ParentLineNo is the row's LineNo, in Norce's order", () => {
    expect(childrenOf(basket, byPartNo('SLASK-A')).map((r) => r.PartNo)).toEqual(['SLASK-F', 'SLASK-G'])
  })

  it('is nothing for a row without children', () => {
    expect(childrenOf(basket, byPartNo('SERVICE-1'))).toEqual([])
  })

  it('is nothing for a row without a LineNo', () => {
    expect(childrenOf([{ ParentLineNo: undefined, Quantity: 1 }], { Quantity: 1 })).toEqual([])
  })
})

describe('shopperQuantity', () => {
  it('counts the service and the package once each: 2, not 5 or 1', () => {
    expect(shopperQuantity(basket)).toBe(2)
  })

  it('counts the quantity of a row, and a row Norce marks not editable', () => {
    expect(shopperQuantity([row('A', 1, STANDARD, { Quantity: 3 }), row('B', 2, STANDARD, { IsEditable: false })])).toBe(4)
  })

  it('is 0 for a basket with only fees', () => {
    expect(shopperQuantity([row('F', 1, FREIGHT), row('I', 2, INVOICE)])).toBe(0)
  })
})
