// Mock scaffolding, not a pattern to copy. A real storefront asks Norce for a
// product - getProduct and getProductById in index.js do, with
// GetProductByUniqueName and GetProduct - and Norce finds it. Mock mode instead
// serves saved answers from mockdata/products/<culture>/<uniqueName>.json: what
// GetProductByUniqueName returned for that name in that culture, captured with
// fetchdata/fetch.http. Both a product's shared name and each variant's own name
// have a capture, since Norce answers a variant's name with that variant's Id and
// PartNo at the root. A product's promotions are served the same way, from
// mockdata/promos/<culture>/<uniqueName>.json.

const fs = require('fs');
const path = require('path');

const dataDir = path.join(__dirname, '../mockdata');

function readMock(fileName) {
    return JSON.parse(fs.readFileSync(path.join(dataDir, fileName), 'utf8'));
}

// Every capture, with the culture and name it was asked for. A capture that
// cannot be read is left out, so one broken file does not break the others. So
// is one without a product in it: Norce answers a name it does not find with
// 200 and null, and fetch.http saves that answer like any other.
function captures() {
    return fs.readdirSync(path.join(dataDir, 'products'), { recursive: true })
        .filter((file) => file.endsWith('.json'))
        .flatMap((file) => {
            try {
                const product = readMock(path.join('products', file));
                if (!product?.Id) throw new Error('there is no product in it');
                return [{ culture: path.dirname(file), name: path.basename(file, '.json'), product }];
            } catch (error) {
                console.error(`[MOCK] Left out mockdata/products/${file}:`, error.message);
                return [];
            }
        });
}

// Norce compares unique names without regard to case, so the mock does too.
function sameName(name, other) {
    return name.toLowerCase() === other?.toLowerCase();
}

// By name: the capture for this name in this culture. Failing that, the name
// from the other culture - the product list fixture has sv-SE names only - or by
// Id: the product's capture by its shared name in this culture. Anything else is
// product.json. A request without a culture gets the application's primary
// culture, as Norce answers one.
function mockProduct(culture, { uniqueName, id }) {
    culture = culture || primaryCulture();
    const all = captures();

    if (uniqueName) {
        const exact = all.find((c) => c.culture === culture && sameName(c.name, uniqueName));
        if (exact) return exact.product;
        id = all.find((c) => sameName(c.name, uniqueName))?.product.Id;
    }

    const ids = (p) => [p.Id, ...(p.Variants ?? []).map((v) => v.Id)].map(String);
    const shared = id !== undefined && all.find((c) =>
        c.culture === culture && sameName(c.name, c.product.UniqueName) && ids(c.product).includes(String(id)));
    return shared ? shared.product : readMock('product.json');
}

// The promotions of the product mockProduct serves for this name: what
// ListPromotionsByProductUniqueName answered for the name in this culture, or,
// for a name mockProduct finds some other way, for that product's shared name.
// So the promotions on a mock page always belong to the product the page shows.
// One promotions file for every product put the Trejon's promotion on the
// chainsaw (PEX-941). Which promotions apply is Norce's decision; the mock only
// replays its answers and works none of it out from a promotion's
// ProductFilters. A product without a capture has no promotions.
function mockPromos(culture, uniqueName) {
    culture = culture || primaryCulture();
    return promosCapture(culture, uniqueName)
        ?? promosCapture(culture, mockProduct(culture, { uniqueName })?.UniqueName)
        ?? [];
}

// The file is looked up in the listing, never built from the name, so a name
// like ../x reads nothing.
function promosCapture(culture, uniqueName) {
    const file = fs.readdirSync(path.join(dataDir, 'promos'), { recursive: true })
        .find((f) => f.endsWith('.json') && path.dirname(f) === culture && sameName(path.basename(f, '.json'), uniqueName));
    return file ? readMock(path.join('promos', file)) : undefined;
}

function primaryCulture() {
    return readMock('cultures.json').Cultures.Default.Code;
}

module.exports = { captures, mockProduct, mockPromos };
