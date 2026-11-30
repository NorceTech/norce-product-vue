// Mock scaffolding, not a pattern to copy. A real storefront asks Norce for a
// product - getProduct and getProductById in index.js do, with
// GetProductByUniqueName and GetProduct - and Norce finds it. Mock mode instead
// serves saved answers from mockdata/products/<culture>/<uniqueName>.json: what
// GetProductByUniqueName returned for that name in that culture, captured with
// fetchdata/fetch.http. Both a product's shared name and each variant's own name
// have a capture, since Norce answers a variant's name with that variant's Id and
// PartNo at the root.

const fs = require('fs');
const path = require('path');

const dataDir = path.join(__dirname, '../mockdata');

function readMock(fileName) {
    return JSON.parse(fs.readFileSync(path.join(dataDir, fileName), 'utf8'));
}

// Every capture, with the culture and name it was asked for. A capture that
// cannot be read is left out, so one broken file does not break the others.
function captures() {
    return fs.readdirSync(path.join(dataDir, 'products'), { recursive: true })
        .filter((file) => file.endsWith('.json'))
        .flatMap((file) => {
            try {
                return [{ culture: path.dirname(file), name: path.basename(file, '.json'), product: readMock(path.join('products', file)) }];
            } catch (error) {
                console.error(`[MOCK] Could not read mockdata/products/${file}:`, error.message);
                return [];
            }
        });
}

// By name: the capture for this name in this culture. Failing that, the name
// from the other culture - the product list fixture has sv-SE names only - or by
// Id: the product's capture by its shared name in this culture. Anything else is
// product.json. A request without a culture gets the application's primary
// culture, as Norce answers one.
function mockProduct(culture, { uniqueName, id }) {
    culture = culture || readMock('cultures.json').Cultures.Default.Code;
    const all = captures();

    if (uniqueName) {
        const exact = all.find((c) => c.culture === culture && c.name === uniqueName);
        if (exact) return exact.product;
        id = all.find((c) => c.name === uniqueName)?.product.Id;
    }

    const ids = (p) => [p.Id, ...(p.Variants ?? []).map((v) => v.Id)].map(String);
    const shared = id !== undefined && all.find((c) =>
        c.culture === culture && c.name === c.product.UniqueName && ids(c.product).includes(String(id)));
    return shared ? shared.product : readMock('product.json');
}

module.exports = { captures, mockProduct };
