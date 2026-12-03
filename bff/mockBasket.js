// In-memory basket used when the BFF runs in mock mode.
//
// Why this exists: the Storefront course ends *at* the basket — it is module 6,
// Basket and Customers — and the checkout course builds on it. Serving the same
// static basket.json for every call meant "add to cart", "change quantity" and
// "remove" all appeared to do nothing without live API credentials. This module
// makes those operations actually work offline.
//
// It deliberately mirrors what the Norce Shopping Service returns from
// GetBasket, including two details that trip people up:
//
//   1. `Price` on a basket row is not the price to show. Norce documents it as
//      a snapshot of `PriceDisplay`, taken when the basket is bought, and
//      nullable until then; Norce Open Demo answers 0 for an open basket (see
//      mockdata/basket.json), and the mock does the same. The price you
//      display is `PriceDisplay` (ex VAT) / `PriceDisplayIncVat` (inc VAT).
//      `PriceOriginal` is the price before promotions.
//   2. Not every row is something the shopper picked, and `Type` does not
//      say which: it is the product's SKU type. Freight (3), invoice fee (9)
//      and sales tax (35) are rows Norce adds itself; a service or a package
//      is chosen like any article, and a package's contents come back as rows
//      of their own with a `ParentLineNo`. The mock makes only article rows
//      (type 1) and one freight row. See productpage-vue/src/lib/basketRows.ts.
//
// Prices are resolved here, on the server, from the mock product catalogue —
// never taken from the request body. That is how the live Shopping Service
// behaves too, and it is the reason the frontend must not send prices.

const fs = require('fs');
const path = require('path');
const { captures } = require('./mockProducts');

const dataDir = path.join(__dirname, '../mockdata');

// Same ids as mockdata/basket.json so a live basket and a mock basket look alike.
const BASKET_ID = 779;
const CURRENCY_ID = 2;
const CURRENCY_CODE = 'SEK';
const DEFAULT_VAT_RATE = 1.25;

// Freight is a fee row Norce adds to the basket, not a product the user picked.
const FREIGHT_ROW = {
    ProductId: 12,
    PartNo: '100000',
    Name: 'Freight fee',
    UniqueName: 'freight-fee',
    PriceListId: 4,
    PriceOriginal: 79.0,
    PriceDisplay: 0.0, // free freight in this demo application
    Type: 3,
    StatusId: 4,
    UOM: '',
    ImageKey: null,
};

// The SKU types Norce sums as freight and fees in Summary, as in basketRows.ts.
const FREIGHT_TYPE = 3;
const FEE_TYPES = [FREIGHT_TYPE, 9, 35];
const isFee = (row) => FEE_TYPES.includes(row.Type);

let basket = null;
let nextItemId = 1540;
let catalogue = null;

// As in Norce: a new row gets the highest line number plus one, and removing a
// row leaves the others with the numbers they had.
function nextLineNo() {
    return basket.Items.reduce((highest, row) => Math.max(highest, row.LineNo), 0) + 1;
}

function readMock(fileName) {
    const filePath = path.join(dataDir, fileName);
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

// Build a PartNo -> product lookup from the mock product data: product.json and
// the captures that mockProducts.js serves. A product with variants is sold by
// its variants' PartNos, so only they go in; the root of a capture by a
// variant's name carries that variant's PartNo but the whole product's name.
function getCatalogue() {
    if (catalogue) return catalogue;

    catalogue = new Map();
    const add = (p) => {
        if (!p || !p.PartNo) return;
        catalogue.set(String(p.PartNo), {
            ProductId: p.Id,
            PartNo: String(p.PartNo),
            Name: p.Name,
            UniqueName: p.UniqueName,
            PriceListId: p.PriceListId ?? null,
            PriceExVat: p.Price ?? 0,
            PriceIncVat: p.PriceIncVat ?? null,
            VatRate: p.VatRate ?? DEFAULT_VAT_RATE,
            ImageKey: p.ImageKey ?? null,
            UOM: p.UOM ?? 'st',
        });
    };

    const products = captures().map((c) => c.product);
    try {
        products.push(readMock('product.json'));
    } catch (error) {
        console.error('[MOCK BASKET] Could not read product.json:', error.message);
    }
    for (const product of products) {
        (product.Variants?.length ? product.Variants : [product]).forEach(add);
    }

    return catalogue;
}

function round(value) {
    return Math.round(value * 100) / 100;
}

function buildRow(partNo, quantity) {
    const product = getCatalogue().get(String(partNo));

    if (!product) {
        // Unknown PartNo: create the row anyway so the flow is not blocked, but
        // do not invent a price. A 0 kr row is a visible signal that the mock
        // catalogue does not know this article.
        console.warn(`[MOCK BASKET] PartNo ${partNo} not found in mock catalogue - price set to 0.`);
        return {
            Id: nextItemId++,
            LineNo: nextLineNo(),
            ProductId: null,
            PartNo: String(partNo),
            Name: String(partNo),
            UniqueName: null,
            Quantity: quantity,
            Price: 0.0,
            PriceDisplay: 0.0,
            PriceDisplayIncVat: 0.0,
            PriceOriginal: 0.0,
            PriceOriginalIncVat: 0.0,
            VatRate: DEFAULT_VAT_RATE,
            PriceListId: null,
            UOM: 'st',
            ImageKey: null,
            Type: 1,
            StatusId: 1,
            IsBuyable: true,
            IsEditable: true,
        };
    }

    const vatRate = product.VatRate || DEFAULT_VAT_RATE;
    const exVat = product.PriceExVat;
    const incVat = product.PriceIncVat ?? round(exVat * vatRate);

    return {
        Id: nextItemId++,
        LineNo: nextLineNo(),
        ProductId: product.ProductId,
        PartNo: product.PartNo,
        Name: product.Name,
        UniqueName: product.UniqueName,
        Quantity: quantity,
        // As Open Demo answers for an open basket: Price is 0 and PriceDisplay
        // is what is charged. See the note at the top of this file.
        Price: 0.0,
        PriceDisplay: exVat,
        PriceDisplayIncVat: incVat,
        PriceOriginal: exVat,
        PriceOriginalIncVat: incVat,
        VatRate: vatRate,
        PriceListId: product.PriceListId,
        UOM: product.UOM,
        ImageKey: product.ImageKey,
        Type: 1,
        StatusId: 1,
        IsBuyable: true,
        IsEditable: true,
    };
}

function buildFreightRow() {
    const vatRate = DEFAULT_VAT_RATE;
    return {
        ...FREIGHT_ROW,
        Id: nextItemId++,
        LineNo: nextLineNo(),
        Quantity: 1.0,
        Price: 0.0,
        PriceDisplayIncVat: round(FREIGHT_ROW.PriceDisplay * vatRate),
        PriceOriginalIncVat: round(FREIGHT_ROW.PriceOriginal * vatRate),
        VatRate: vatRate,
        IsBuyable: true,
        IsEditable: false,
    };
}

// Norce spells the freight bucket "Freigt" in the Summary object. Kept as-is so
// the mock matches the real response byte for byte.
function amountBucket(rows) {
    const amount = rows.reduce((sum, row) => sum + row.PriceDisplay * row.Quantity, 0);
    const amountIncVat = rows.reduce((sum, row) => sum + row.PriceDisplayIncVat * row.Quantity, 0);
    return {
        Amount: round(amount),
        Vat: round(amountIncVat - amount),
        AmountIncVat: round(amountIncVat),
    };
}

function recalculate() {
    // As Norce's Summary: Items is every row but the fees and a package's
    // contents, Freigt the freight rows, Fees invoice fee and sales tax.
    const itemRows = basket.Items.filter((row) => !isFee(row) && row.ParentLineNo == null);
    const freightRows = basket.Items.filter((row) => row.Type === FREIGHT_TYPE);
    const feeRows = basket.Items.filter((row) => isFee(row) && row.Type !== FREIGHT_TYPE);

    basket.Summary = {
        Items: amountBucket(itemRows),
        Freigt: amountBucket(freightRows),
        Fees: amountBucket(feeRows),
        Total: amountBucket(basket.Items),
    };

    return basket;
}

function emptyBasket() {
    return {
        Id: BASKET_ID,
        CustomerId: null,
        CompanyId: null,
        StatusId: 3,
        CurrencyId: CURRENCY_ID,
        CurrencyCode: CURRENCY_CODE,
        Comment: null,
        OrderReference: null,
        DiscountCode: null,
        IsEditable: true,
        IsBuyable: true,
        Items: [],
        Info: [],
        AppliedPromotions: [],
        PaymentMethodId: null,
        DeliveryMethodId: null,
        SalesAreaId: 1,
        Summary: null,
    };
}

function ensureBasket() {
    if (!basket) {
        basket = emptyBasket();
        recalculate();
    }
    return basket;
}

/** GetBasket */
function get() {
    ensureBasket();
    return recalculate();
}

/** CreateBasket - optionally seeded with items */
function create(items = []) {
    basket = emptyBasket();
    nextItemId = 1540;

    const seed = Array.isArray(items) ? items : [];
    seed.filter((item) => item && item.PartNo).forEach((item) => {
        basket.Items.push(buildRow(item.PartNo, Number(item.Quantity) || 1));
    });

    if (basket.Items.length) {
        basket.Items.push(buildFreightRow());
    }

    return recalculate();
}

/** InsertBasketItem - adds quantity to an existing row if the PartNo is already there */
function insertItem(partNo, quantity = 1) {
    ensureBasket();

    const existing = basket.Items.find(
        (row) => !isFee(row) && row.ParentLineNo == null && row.IsEditable && row.PartNo === String(partNo)
    );
    if (existing) {
        existing.Quantity += Number(quantity) || 1;
    } else {
        // The product rows are listed ahead of the freight row. That is the
        // order in the list only: no row changes its LineNo.
        const freight = basket.Items.filter(isFee);
        const products = basket.Items.filter((row) => !isFee(row));
        basket.Items = [...products, buildRow(partNo, Number(quantity) || 1), ...freight];
        if (!freight.length) basket.Items.push(buildFreightRow());
    }

    return recalculate();
}

/** UpdateBasketItem - by row Id */
function updateItem(itemId, quantity) {
    ensureBasket();

    const row = basket.Items.find((item) => String(item.Id) === String(itemId));
    if (row) {
        row.Quantity = Math.max(1, Number(quantity) || 1);
    }

    return recalculate();
}

/** DeleteBasketItem - by LineNo */
function deleteItem(lineNo) {
    ensureBasket();

    basket.Items = basket.Items.filter((row) => String(row.LineNo) !== String(lineNo));

    // Drop the freight row once the last product row is gone.
    if (basket.Items.every(isFee)) {
        basket.Items = [];
    }

    return recalculate();
}

module.exports = {
    get,
    create,
    insertItem,
    updateItem,
    deleteItem,
};
