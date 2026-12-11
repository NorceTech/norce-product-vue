// BFF (Backend-for-Frontend) for the Norce Academy Checkout demo.
// Proxies Norce Commerce API calls (Product, Shopping, Metadata services)
// and NCO (Norce Checkout Order). Handles OAuth2 authentication and caches
// responses. Serves the local JSON fixtures in /mockdata only when
// MOCK_DATA=true; incomplete live configuration is a startup error rather than
// a quiet fall back to fixtures of another tenant. In mock mode the basket is
// kept in memory (see mockBasket.js) so add/update/remove work offline.

// dotenv-expand lets .env reference other environment variables, e.g.
//   OAUTH_ID="${MY_CLIENT_ID}"
// so credentials can live in the shell or a secret manager and never be
// written into a file in the repo. Plain dotenv does not expand on its own.
require('dotenv-expand').expand(require('dotenv').config());
const express = require('express');
const cache = require('memory-cache');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const axios = require('axios');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mockBasket = require('./mockBasket');
const { mockProduct, mockPromos } = require('./mockProducts');

const app = express();
const logRequests = process.env.LOG_REQUESTS !== 'false';
// Log every incoming request
if (logRequests) {
    app.use((req, res, next) => {
        const timestamp = new Date().toISOString();
        console.log(`[${timestamp}] ${req.method} ${req.originalUrl}`);
        next();
    });
}
app.use(cors());
app.use(express.json());
// The basket id lives in a cookie that the BFF signs - see "Which basket a
// request is about" further down. cookie-parser checks the signature on the
// way in and res.cookie makes it on the way out, both with this secret.
//
// Without BASKET_COOKIE_SECRET the BFF makes one up for this run, so that a
// fresh clone starts without configuration. Every basket is then forgotten
// when the BFF restarts, and the startup log says so. A deployed storefront
// sets its own secret, one per environment, shared by all its instances.
const basketCookieSecret = process.env.BASKET_COOKIE_SECRET || crypto.randomBytes(32).toString('hex');
app.use(cookieParser(basketCookieSecret));
const port = process.env.PORT || 3000;
const cacheDuration = 3600 * 1000; // 1 hour
// The product page's Norce calls have to fit inside the browser's 15 s (see
// api.ts): a token when the cache is cold, then two rounds of reads - product,
// promotions and flags, then relations. 4 s per step keeps the worst case at
// 12 s, so a hanging extra fails in time and /api/productpage leaves it out
// instead of holding the product back. Only /api/productpage passes it: the
// single-call routes, the product list and the metadata reads make one round
// and keep the browser's full 15 s.
const pageCallTimeout = 4000;
// How long before a token expires the BFF stops using it and asks for a new
// one - see getAuthToken. The length is this sample's choice, not a Norce rule.
const tokenExpiryMargin = 60 * 1000;

const apiConfig = {
    api_base: process.env.API_BASE,
    identity_path: process.env.IDENTITY_PATH || "/identity/1.0/connect/token",
    product_service: process.env.PRODUCT_SERVICE || "/commerce/product/1.1",
    metadata_service: process.env.METADATA_SERVICE || "/commerce/metadata/1.1",
    shopping_service: process.env.SHOPPING_SERVICE || "/commerce/shopping/1.1",
    oauth_scope: process.env.OAUTH_SCOPE || "playground",
    // No default: 1042 is the Norce Open Demo application. Pointing the site at
    // another tenant while silently keeping NOD's id gives confusing empty
    // results instead of a clear error.
    application_id: process.env.APPLICATION_ID,
    // Root category that the product list and filters are scoped to.
    category_seed: process.env.CATEGORY_SEED,
    oauth_id: process.env.OAUTH_ID,
    oauth_secret: process.env.OAUTH_SECRET,
    // Norce Checkout does not take the Commerce OAuth token above. It has a
    // token of its own, which Norce provisions per merchant - see sendNcoData.
    nco_token: process.env.NCO_TOKEN,
    nco_base: process.env.NCO_BASE,
    nco_norce_adapter: process.env.NCO_NORCE_ADAPTER || "/checkout/norce-adapter",
    nco_nonpsp_adapter: process.env.NCO_NONPSP_ADAPTER || "/checkout/nonpsp-adapter",
    nco_order_api: process.env.NCO_ORDER_API || "/checkout/order",
    // No fallbacks for these: they are tenant-specific. A hard-coded default
    // silently points another tenant at the wrong merchant, channel or payment
    // method, and the mistake only surfaces deep inside the NCO flow. Missing
    // values are reported at startup instead (see below).
    nco_merchant: process.env.NCO_MERCHANT,
    nco_channel: process.env.NCO_CHANNEL,
    nco_payment_method_id: process.env.NCO_PAYMENT_METHOD_ID,
    nco_delivery_method_id: process.env.NCO_DELIVERY_METHOD_ID
};


// Mock mode is asked for, never fallen into. Missing credentials used to send
// the BFF here silently, which meant `run.ps1 -a <id>` served the Norce Open
// Demo fixtures instead of the application that was asked for - a working
// storefront showing the wrong tenant, which is worse than an error.
const useMockData = process.env.MOCK_DATA === 'true';

if (useMockData) {
    console.log('BFF is running in mock data mode (MOCK_DATA=true).');
    console.log('Product data is served from /mockdata, which is a capture of Norce Open Demo.');
    console.log('The basket lives in memory (mockBasket.js), so add, update and remove work offline.');
    if (apiConfig.application_id && apiConfig.application_id !== '1042') {
        console.log(`[CONFIG] APPLICATION_ID is ${apiConfig.application_id}, but mock mode does not call Norce, so it has no effect.`);
    }
} else {
    const missing = [
        ['API_BASE', apiConfig.api_base],
        ['OAUTH_ID', apiConfig.oauth_id],
        ['OAUTH_SECRET', apiConfig.oauth_secret],
        ['APPLICATION_ID', apiConfig.application_id],
        ['CATEGORY_SEED', apiConfig.category_seed]
    ].filter((entry) => !entry[1]).map((entry) => entry[0]);

    if (missing.length) {
        console.error('='.repeat(70));
        console.error('[CONFIG] Live mode, but the configuration is incomplete.');
        console.error(`[CONFIG] Not set: ${missing.join(', ')}`);
        if (apiConfig.application_id) {
            console.error(`[CONFIG] APPLICATION_ID ${apiConfig.application_id} says which tenant to read, but not`);
            console.error('[CONFIG] where to reach it or with what credentials. It cannot stand in for the rest.');
        }
        console.error('[CONFIG] Copy bff/.env.example to bff/.env and fill it in, or set MOCK_DATA=true');
        console.error('[CONFIG] to work from the fixtures on purpose.');
        console.error('='.repeat(70));
        process.exit(1);
    }

    console.log(`[CONFIG] Live mode: application ${apiConfig.application_id}, root category ${apiConfig.category_seed}, ${apiConfig.api_base}`);

    // The checkout flow writes: it creates baskets and initiates NCO orders in
    // whatever tenant it is pointed at. Worth saying out loud, since the same
    // command that changes tenant also decides where those rows land.
    console.log('[CONFIG] Checkout writes to this tenant: baskets, and NCO orders once initiated.');

    // Report missing checkout configuration up front instead of failing with an
    // opaque 500 halfway through the payment flow.
    const missingNco = ['NCO_BASE', 'NCO_TOKEN', 'NCO_MERCHANT', 'NCO_CHANNEL', 'NCO_PAYMENT_METHOD_ID']
        .filter((name) => !process.env[name]);

    if (missingNco.length) {
        console.warn(`[CONFIG] Checkout (NCO) is not fully configured. Missing: ${missingNco.join(', ')}`);
        console.warn('[CONFIG] Product and basket endpoints work; /api/checkout/* will fail until these are set.');
    }
    if (!apiConfig.nco_delivery_method_id) {
        console.warn('[CONFIG] NCO_DELIVERY_METHOD_ID is not set. Baskets are created without a delivery method, which NCO initiate may reject.');
    }
}

// Which flags the storefront shows as badges is the merchant's choice, not a
// Norce rule. Flag groups are client data: ListFlags gives every flag the
// GroupId of a group the client defines, and a group can hold internal flags,
// such as price rules or a marketplace export, next to the campaign ones. So
// the groups to show are configuration, by id, with no default: unset, no flag
// is a badge. The product page gets only these (see /api/productpage), so a
// flag that is not a badge never reaches the browser.
const badgeFlagGroups = (process.env.BADGE_FLAG_GROUPS ?? '')
    .split(',').map((id) => id.trim()).filter(Boolean);

if (badgeFlagGroups.some((id) => !/^[1-9][0-9]*$/.test(id))) {
    console.error(`[CONFIG] BADGE_FLAG_GROUPS is "${process.env.BADGE_FLAG_GROUPS}". It takes flag group ids separated by commas, such as 1 or 1,4.`);
    process.exit(1);
}
console.log(badgeFlagGroups.length
    ? `[CONFIG] Flags in group${badgeFlagGroups.length > 1 ? 's' : ''} ${badgeFlagGroups.join(', ')} show as badges (BADGE_FLAG_GROUPS).`
    : '[CONFIG] BADGE_FLAG_GROUPS names no flag group, so no flag shows as a badge.');

const isBadge = (flag) => badgeFlagGroups.includes(String(flag?.GroupId));

if (!process.env.BASKET_COOKIE_SECRET) {
    console.log('[CONFIG] BASKET_COOKIE_SECRET is not set, so a random one is used for this run: baskets are forgotten when the BFF restarts.');
}

const dataDir = path.join(__dirname, '../mockdata');
// Throws when the fixture is missing, so that code combining several fixtures
// can decide for itself what a missing one means. readJson below answers the
// request with a 500 instead.
function readFixture(fileName) {
    try {
        const filePath = path.join(dataDir, fileName);
        const fileContent = fs.readFileSync(filePath, 'utf8');
        return JSON.parse(fileContent);
    } catch (error) {
        console.error(`Error reading mock data file ${fileName}:`, error);
        throw error;
    }
}

function readJson(fileName, res) {
    try {
        return readFixture(fileName);
    } catch (error) {
        res.status(500).json({ error: 'Mock data not available' });
        return null;
    }
}


async function getAuthToken(timeout = 0) {
    const cachedToken = cache.get('authToken');
    if (cachedToken) {
        return cachedToken;
    }

    const tokenUrl = `${apiConfig.api_base}${apiConfig.identity_path}`;
    const credentials = new URLSearchParams();
    credentials.append('grant_type', 'client_credentials');
    credentials.append('client_id', apiConfig.oauth_id);
    credentials.append('client_secret', apiConfig.oauth_secret);
    credentials.append('scope', apiConfig.oauth_scope);

    try {
        const response = await axios.post(tokenUrl, credentials, {
            timeout,
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });
        const token = response.data.access_token;
        // Norce says how long the token lives in expires_in, in seconds. It is
        // kept a little shorter than that: cached for the full time, a call
        // made just before expiry would carry a token that has run out when
        // Norce reads it, and get a 401. A token that lives no longer than the
        // margin is used for this call and not kept.
        const keepFor = response.data.expires_in * 1000 - tokenExpiryMargin;
        if (keepFor > 0) cache.put('authToken', token, keepFor);
        return token;
    } catch (error) {
        console.error('Failed to fetch auth token:', error);
        throw new Error('Failed to authenticate with the API');
    }
}

// `timeout` is in milliseconds and covers the token request as well, when one is
// needed. 0, the default, means no limit, as in axios.
async function fetchData(url, cacheKey, timeout = 0) {
    if (!apiConfig.api_base) {
        console.error('ERROR: apiConfig.api_base is undefined. Cannot fetch data from external API.');
        throw new Error('API_BASE is not configured. Please check your .env file.');
    }

    const cachedData = cache.get(cacheKey);
    if (cachedData) {
        console.log(`[CACHE HIT] Key: ${cacheKey}`);
        return cachedData;
    }

    try {
        const token = await getAuthToken(timeout);
        console.log(`[NORCE REQUEST] URL: ${url}`);

        const response = await axios.get(url, {
            timeout,
            headers: {
                'Authorization': `Bearer ${token}`,
                'applicationId': apiConfig.application_id
            }
        });

        cache.put(cacheKey, response.data, cacheDuration);
        return response.data;
    } catch (error) {
        console.error(`[NORCE ERROR] Failed to fetch data from ${url}:`, error.message);
        throw error;
    }
}

async function fetchDataNoCache(url) {
    if (!apiConfig.api_base) {
        console.error('ERROR: apiConfig.api_base is undefined. Cannot fetch data from external API.');
        throw new Error('API_BASE is not configured. Please check your .env file.');
    }

    try {
        const token = await getAuthToken();
        console.log(`[NORCE REQUEST] URL: ${url}`);

        const response = await axios.get(url, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'applicationId': apiConfig.application_id
            }
        });

        return response.data;
    } catch (error) {
        console.error(`[NORCE ERROR] Failed to fetch data from ${url}:`, error.message);
        throw error;
    }
}

async function sendData(method, url, data) {
    if (!apiConfig.api_base) {
        console.error('ERROR: apiConfig.api_base is undefined. Cannot send data to external API.');
        throw new Error('API_BASE is not configured. Please check your .env file.');
    }

    try {
        const token = await getAuthToken();
        console.log(`[NORCE REQUEST] ${method.toUpperCase()} URL: ${url}`);

        const response = await axios({
            method,
            url,
            data,
            headers: {
                'Authorization': `Bearer ${token}`,
                'applicationId': apiConfig.application_id,
                'Content-Type': 'application/json'
            }
        });

        return response.data;
    } catch (error) {
        console.error(`[NORCE ERROR] Failed to send data to ${url}:`, error.message);
        throw error;
    }
}

// Reply with a 500 that says why. In a training demo the reason is the lesson;
// a bare "Failed to ..." sends people to the logs for no good reason.
function failWith(res, fallback, error) {
    const status = error?.response?.status;
    res.status(500).json({
        error: fallback,
        reason: error?.message ?? String(error),
        ...(status && { upstreamStatus: status })
    });
}

// Norce Checkout is authorised differently from Norce Commerce. A Commerce call
// carries an OAuth token that the BFF fetches with its client id and secret
// (getAuthToken). A Checkout call carries a static Bearer token that Norce
// provisions for one merchant, together with the x-merchant and x-channel
// headers. The Commerce token is not a stand-in for it: Checkout answers it
// with 401 "Token not authorized for this merchant", on playground too. So
// there is no fallback to it here, and a missing NCO_TOKEN is named instead.
async function sendNcoData(method, url, data) {
    const missing = [
        ['NCO_BASE', apiConfig.nco_base],
        ['NCO_TOKEN', apiConfig.nco_token],
        ['NCO_MERCHANT', apiConfig.nco_merchant],
        ['NCO_CHANNEL', apiConfig.nco_channel]
    ].filter((entry) => !entry[1]).map((entry) => entry[0]);

    if (missing.length) {
        console.error(`ERROR: NCO is not configured. Missing: ${missing.join(', ')}`);
        throw new Error(`Missing NCO configuration: ${missing.join(', ')}. Please check your .env file.`);
    }

    try {
        // NCO_TOKEN may be written with or without the "Bearer " in front.
        const token = String(apiConfig.nco_token);
        const authHeader = token.toLowerCase().startsWith('bearer ') ? token : `Bearer ${token}`;

        const headerLog = {
            'x-merchant': apiConfig.nco_merchant,
            'x-channel': apiConfig.nco_channel,
            'content-type': 'application/json',
            'authorization': `${authHeader.slice(0, 10)}...`
        };
        console.log(`[NORCE REQUEST] ${method.toUpperCase()} URL: ${url}`);
        console.log('[NORCE REQUEST] Headers:', headerLog);

        const response = await axios({
            method,
            url,
            data,
            headers: {
                'Authorization': authHeader,
                'x-merchant': apiConfig.nco_merchant,
                'x-channel': apiConfig.nco_channel,
                'Content-Type': 'application/json'
            }
        });

        return response.data;
    } catch (error) {
        if (error.response) {
            console.error(`[NORCE ERROR] ${method.toUpperCase()} ${url} -> ${error.response.status}`, error.response.data);
        } else {
            console.error(`[NORCE ERROR] Failed to send data to ${url}:`, error.message);
        }
        throw error;
    }
}

// Only PartNo and Quantity are accepted from the browser, for a new row and for
// a changed one. Norce reads much more from a basket item when it is sent:
// Price with IsPriceManual sets the row's price, and PriceListId with
// PriceListLocked ties the row to a price list. Forwarding the request body
// would hand both to the browser, which is a price manipulation hole and the
// wrong pattern to copy into a real storefront.
//
// It never throws, whatever the body holds, and the routes call it before
// their try for that reason. A PartNo or a Quantity is text or a number here;
// anything else is refused, not converted. JSON can carry an object that
// String() and Number() throw on - {"PartNo": {"toString": 1}} is one - and
// that throw used to stop the BFF.
function toBasketItem(raw) {
    const isTextOrNumber = (value) => typeof value === 'string' || typeof value === 'number';

    if (!isTextOrNumber(raw?.PartNo) || !raw.PartNo) return null;

    const quantity = isTextOrNumber(raw.Quantity) ? Number(raw.Quantity) : NaN;
    return {
        PartNo: String(raw.PartNo),
        Quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1
    };
}

// The query every basket call sends to Norce. The culture is the only part of
// it that comes from the request's query string, as for the product calls;
// `extra` is what the route adds itself: the basket id from the signed cookie
// and a line number from its path. Those go through URLSearchParams too, which
// encodes them: Express decodes a route parameter, so a line number sent as
// `3%26pricelistSeed%3D22` and written straight into the address would add a
// parameter of its own.
//
// pricelistSeed and currencyId are left out on purpose. Norce prices the basket
// again on every call, by that call's pricelistSeed, and takes any of the
// client's price lists in it, not only the application's. Forwarded from the
// browser, it let a shopper add a member or contract price list to the request
// and get that list's prices in the basket. Without the parameter Norce uses
// the application's price lists, together with those of the customer and
// company on the basket. A storefront that does need a seed decides it here,
// on the server, from who is logged in.
function basketParams(req, extra = {}) {
    const { culture } = req.query;
    return new URLSearchParams({
        format: 'json',
        ...(culture && { cultureCode: culture }),
        ...extra
    }).toString();
}

// CreateBasket and InsertBasketItem record who made the row: createdBy is an
// account id in Norce. This storefront has no logged-in users, so the BFF
// states one account for every shopper. Like the rest of the basket's context
// it is never read from the request.
const basketCreatedBy = 1;

// Answers a basket call that failed. A failed Norce call has already been
// logged with what Norce said, in sendData. Anything else - a throw from
// mockBasket.js, say - has been logged nowhere, so it is logged here. The
// routes below catch in both modes for the same reason: they are async, and an
// error that escapes an async route stops the whole BFF in Express 4 instead
// of failing the one request.
function basketFailed(res, message, error) {
    if (!axios.isAxiosError(error)) console.error(`[BASKET] ${message}:`, error?.message ?? error);
    res.status(500).json({ error: message });
}

// Which basket a request is about.
//
// The browser never says. A Norce basket id is a running number, so a BFF that
// takes it from the address or the body gives every shopper every other
// shopper's basket: count down from your own id and read theirs, or change it.
// The BFF keeps the id instead, in a cookie it sets when the basket is created.
//
// The cookie is signed, because a cookie comes from the browser too and a
// plain one is as easy to change as an address. The signature is made with a
// secret that only the BFF has (see cookieParser at the top), so an id the BFF
// did not write fails the check and reads as no basket at all.
//
// httpOnly keeps the page's scripts from reading the cookie. sameSite 'lax'
// keeps another site from sending it along with a POST, PUT or DELETE of its
// own. secure follows the request: it is set when the request came over HTTPS,
// which behind a proxy needs Express's `trust proxy` setting, as req.ip does.
const basketCookie = 'basket';
// How long a basket is remembered is this sample's choice, not a Norce rule:
// Norce keeps the basket whether the cookie is there or not.
const basketCookieDays = 30;

function basketCookieAttributes(req) {
    return { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/api' };
}

// The id is always the one Norce answered with, never one from the request.
function rememberBasket(req, res, basketId) {
    res.cookie(basketCookie, String(basketId), {
        ...basketCookieAttributes(req),
        signed: true,
        maxAge: basketCookieDays * 24 * 60 * 60 * 1000
    });
}

function forgetBasket(req, res) {
    res.clearCookie(basketCookie, basketCookieAttributes(req));
}

// The basket id from the cookie, or null. cookie-parser answers false for a
// cookie whose signature does not match, and leaves out one that is not signed.
function basketIdFrom(req) {
    return req.signedCookies[basketCookie] || null;
}

// Answers a call that needs a basket when the request has none: no cookie, or
// one the BFF did not sign. 404, because for this shopper there is no such
// basket, whatever number the cookie claimed.
function noBasket(res) {
    res.status(404).json({ error: 'No basket' });
}

// The product page's Norce calls, one function per call. Each owns its
// parameters and its cache key and makes exactly one request through fetchData,
// so the routes below only decide which calls to make and in what order - and
// how long each may take, through `timeout`, which goes on to fetchData. In
// mock mode each returns its fixture, the product and its promotions through
// mockProducts.js, which keeps that order identical in both modes.

// Norce sends what a product costs the merchant along with what it sells for:
// CostPurchase and CostUnit, "included for margin calculations". The product
// otherwise reaches the browser as Norce sent it (see "What the sample
// simplifies" in the README), but passing these through would put the purchase
// cost in every visitor's browser. So the BFF takes them out: from the product,
// and from each of its variants, which carry their own.
function withoutCosts(product) {
    if (!product) return product;

    const { CostPurchase, CostUnit, ...rest } = product;
    if (Array.isArray(rest.Variants)) rest.Variants = rest.Variants.map(withoutCosts);
    return rest;
}

// Norce Product Service — a single product by its unique name (slug)
async function getProduct(uniqueName, culture, timeout = 0) {
    if (useMockData) return withoutCosts(mockProduct(culture, { uniqueName }));

    const queryParams = new URLSearchParams({
        format: 'json',
        uniqueName: uniqueName,
        statusSeed: '1,3',                          // Active (1) + Expiring (3)
        ...(culture && { cultureCode: culture }),    // Norce uses cultureCode for localized responses
    }).toString();

    const url = `${apiConfig.api_base}${apiConfig.product_service}/GetProductByUniqueName?${queryParams}`;
    return withoutCosts(await fetchData(url, `product_${uniqueName}_${culture}`, timeout));
}

// Norce Product Service — a single product by its internal Id. Unlike the
// unique name, the Id is the same in every culture.
async function getProductById(productId, culture) {
    if (useMockData) return mockProduct(culture, { id: productId });

    const queryParams = new URLSearchParams({
        format: 'json',
        id: productId,
        statusSeed: '1,3',
        ...(culture && { cultureCode: culture }),
    }).toString();

    const url = `${apiConfig.api_base}${apiConfig.product_service}/GetProduct?${queryParams}`;
    return fetchData(url, `product_id_${productId}_${culture}`);
}

// Norce Product Service — active promotions for a product, by its unique name
async function getPromos(uniqueName, culture, timeout = 0) {
    if (useMockData) return mockPromos(culture, uniqueName);

    const queryParams = new URLSearchParams({
        format: 'json',
        uniqueName: uniqueName,
        statusSeed: '1,3',
        ...(culture && { cultureCode: culture }),
    }).toString();

    const url = `${apiConfig.api_base}${apiConfig.product_service}/ListPromotionsByProductUniqueName?${queryParams}`;
    return fetchData(url, `promos_${uniqueName}_${culture}`, timeout);
}

// Norce Product Service — all product flags (New, Sale, etc.), to resolve FlagIdSeed
async function getFlags(culture, timeout = 0) {
    if (useMockData) return readFixture('flags.json');

    const queryParams = new URLSearchParams({
        format: 'json',
        ...(culture && { cultureCode: culture }),
    }).toString();

    const url = `${apiConfig.api_base}${apiConfig.product_service}/ListFlags?${queryParams}`;
    return fetchData(url, `flags_${culture}`, timeout);
}

// Norce Product Service — related products (accessories, alternatives, etc.)
async function getRelations(productId, culture, timeout = 0) {
    if (useMockData) return readFixture('relations.json');

    const queryParams = new URLSearchParams({
        format: 'json',
        productId: productId,
        statusSeed: '1,3',
        ...(culture && { cultureCode: culture }),
    }).toString();

    const url = `${apiConfig.api_base}${apiConfig.product_service}/ListProductRelations?${queryParams}`;
    return fetchData(url, `relations_${productId}_${culture}`, timeout);
}

// Everything the product page shows, in one request from the browser.
//
// The product, its promotions and the flag list do not depend on each other:
// promotions are looked up by unique name and flags take no product at all, so
// the three go to Norce together. Relations need the product's Id, which the
// route does not carry, so they follow once the product is back. That is the
// fetch pattern from the Storefront Architecture module, minus the mapping step
// (see "What the sample simplifies" in the README).
//
// Only the product decides whether there is a page. Promotions, flags and
// relations are extras: if one fails, the page renders without it, and
// `errors` says what was left out. Every call gets pageCallTimeout, so that
// one that hangs fails while the browser is still waiting for the answer.
app.get('/api/productpage/:uniqueName', async (req, res) => {
    const { uniqueName } = req.params;
    const { culture } = req.query;

    const errors = [];
    const leaveOut = (context) => (error) => {
        console.error(`[PRODUCT PAGE] ${context} left out:`, error.message);
        errors.push({ context, message: error.message });
        return [];
    };

    let product, promotions, flags;
    try {
        [product, promotions, flags] = await Promise.all([
            getProduct(uniqueName, culture, pageCallTimeout),
            getPromos(uniqueName, culture, pageCallTimeout).catch(leaveOut('Promos')),
            getFlags(culture, pageCallTimeout).catch(leaveOut('Flags')),
        ]);
    } catch (error) {
        if (error.response && error.response.status === 404) {
            res.status(404).json({ error: 'Product not found' });
        } else {
            res.status(500).json({ error: 'Failed to fetch product data' });
        }
        return;
    }

    // GetProductByUniqueName answers an unknown name with 200 and null, not 404.
    if (!product) {
        res.status(404).json({ error: 'Product not found' });
        return;
    }

    // Only the flags the storefront shows as badges - see BADGE_FLAG_GROUPS.
    flags = Array.isArray(flags) ? flags.filter(isBadge) : [];

    const relations = await getRelations(product.Id, culture, pageCallTimeout).catch(leaveOut('Relations'));

    res.json({ product, promotions, relations, flags, errors });
});

// A product's unique name in one culture, looked up by its Id.
//
// Unique names are per culture: Norce Open Demo's softshell jacket is
// blaklader-4949-softshell-jakke in sv-SE and blaklader-4949-softshell-jacket
// in en-GB. GetProductByUniqueName finds a name only in its own culture, or
// when it is the product's default name, and answers anything else with 200
// and null. So a language switch on the product page cannot just ask for the
// same name again: the page sends the product's Id, which does not change, and
// moves to the name this returns.
//
// ?variant=true asks for the name of the variant with this Id instead. A page
// reached by a variant's own name keeps that variant across the switch that
// way. The root's UniqueName is always the product's shared name, whichever
// variant's Id was asked for, so the variant's name is read from Variants.
app.get('/api/uniquename/:productId', async (req, res) => {
    try {
        const product = await getProductById(req.params.productId, req.query.culture);
        // Like GetProductByUniqueName, GetProduct answers an unknown Id with
        // 200 and null.
        if (!product) {
            res.status(404).json({ error: 'Product not found' });
            return;
        }
        const variant = req.query.variant === 'true'
            ? (product.Variants ?? []).find(v => String(v.Id) === req.params.productId)
            : undefined;
        if (variant?.UniqueName) {
            res.json({ uniqueName: variant.UniqueName });
            return;
        }
        // PIM builds the unique URL from the name, so a product with no name in
        // this culture has no page in it either.
        if (!product.UniqueName) {
            res.status(404).json({ error: 'Product has no unique name in this culture' });
            return;
        }
        // A variant without a name of its own here is still on the product's
        // page. Its Id comes back too, so the page can select it - this repo's
        // choice of address, ?variant=<Id>, not something Norce defines.
        res.json({ uniqueName: product.UniqueName, ...(variant && { variantId: variant.Id }) });
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch product data' });
    }
});

// One route per call. The product page no longer uses these - it calls
// /api/productpage above - but the Fetching Product Data lessons still send you
// to them, so they stay until those lessons move on.
app.get('/api/product/:uniqueName', async (req, res) => {
    try {
        const productData = await getProduct(req.params.uniqueName, req.query.culture);
        res.json(productData);
    } catch (error) {
        if (error.response && error.response.status === 404) {
            res.status(404).json({ error: 'Product not found' });
        } else {
            res.status(500).json({ error: 'Failed to fetch product data' });
        }
    }
});

app.get('/api/relations/:productId', async (req, res) => {
    try {
        const relationsData = await getRelations(req.params.productId, req.query.culture);
        res.json(relationsData);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch relations data' });
    }
});

app.get('/api/promos/:uniqueName', async (req, res) => {
    try {
        const promosData = await getPromos(req.params.uniqueName, req.query.culture);
        res.json(promosData);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch promos data' });
    }
});

app.get('/api/flags', async (req, res) => {
    try {
        const flagsData = await getFlags(req.query.culture);
        res.json(flagsData);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch flags data' });
    }
});

// The query ListProducts2 and ListProductFilters2 are sent, which both list
// routes build the same way so that the filters always describe the products.
// Three parameters come from the request's query string: the culture, and the
// two the listing page sends, `filter` and `searchString`. They are taken by
// name, and only as text: Express reads `filter[a]=1` as an object and a
// repeated `filter` as an array. Such a request gets null, and the route
// answers 400, because dropping the filter instead would list the whole
// category and look like an answer. Everything else is the BFF's: the category
// and statuses to list, and the context the prices are taken from.
//
// pricelistSeed and currencyId are left out on purpose, as in the basket calls.
// ListProducts2 prices by the call's pricelistSeed and takes any of the
// client's price lists in it, not only the application's. Forwarded from the
// browser, a member or contract price list in the address showed that list's
// prices in the listing. Without the parameter Norce uses the application's
// price lists. A storefront that does need a seed decides it here, on the
// server, from who is logged in, and sends the basket the same one.
//
// The query is also the cache key below, so a parameter that is not passed on
// cannot add a cache entry either.
function listParams(req) {
    const { culture, filter, searchString } = req.query;
    if (![culture, filter, searchString].every(v => v === undefined || typeof v === 'string')) return null;

    return new URLSearchParams({
        format: 'json',
        categorySeed: apiConfig.category_seed,       // CATEGORY_SEED - root category to scope the catalogue to
        statusSeed: '1,3',
        ...(culture && { cultureCode: culture }),
        ...(filter && { filter }),
        ...(searchString && { searchString }),
    }).toString();
}

const badListQuery = 'culture, filter and searchString are each given once, as text';

// Norce Product Service — list products with optional filters
app.get('/api/products', async (req, res) => {
    // Checked ahead of the mock branch, so a request mock mode answers is one
    // live mode would answer too.
    const queryString = listParams(req);
    if (!queryString) return res.status(400).json({ error: badListQuery });

    if (useMockData) {
        const data = readJson('productlist.json', res);
        if (data) res.json(data);
        return;
    }

    const url = `${apiConfig.api_base}${apiConfig.product_service}/ListProducts2?${queryString}`;
    const cacheKey = `products_${queryString}`;

    try {
        const productsData = await fetchData(url, cacheKey);
        res.json(productsData);
    } catch (error) {
        console.error('Failed to fetch products:', error.message);
        res.status(500).json({ error: 'Failed to fetch products data' });
    }
});

// Norce Product Service — fetch available filter facets (brand, price range, etc.)
app.get('/api/productfilters', async (req, res) => {
    const queryString = listParams(req);
    if (!queryString) return res.status(400).json({ error: badListQuery });

    if (useMockData) {
        const data = readJson('productfilters.json', res);
        if (data) {
            res.json(data);
        }
        return;
    }

    const url = `${apiConfig.api_base}${apiConfig.product_service}/ListProductFilters2?${queryString}`;
    const cacheKey = `products_filters_${queryString}`;

    try {
        const filtersData = await fetchData(url, cacheKey);
        res.json(filtersData);
    } catch (error) {
        console.error('Failed to fetch product filters data:', error.message);
        res.status(500).json({ error: 'Failed to fetch product filters data' });
    }
});

// Norce Metadata Service - fetch available cultures/languages from the application config
// GetApplication answers with the whole application object. The frontend wants
// the culture list plus the storefront's own name, so trim it to that rather
// than shipping the entire payload to the browser.
//
// Both the mock and the live branch must run through the same shaping -
// returning the raw object in mock mode is what used to leave the language
// selector missing whenever the BFF ran without credentials.
function shapeApplication(appData) {
    const cultures = Array.isArray(appData?.Cultures?.List)
        ? appData.Cultures.List
        : Array.isArray(appData) ? appData : null;

    if (!cultures) return null;

    return {
        Id: appData?.Id ?? null,
        Name: appData?.Name ?? null,
        Url: appData?.Url ?? null,
        // The client owning this application. Image addresses are not built
        // from it: the media CDN host is configuration, see cdnImg in
        // useHelpers.ts.
        ClientId: appData?.Client?.Id ?? null,
        ClientName: appData?.Client?.Name ?? null,
        Cultures: cultures,
        // The application's primary culture - GetApplication calls it
        // Cultures.Default. It is what Norce answers in when a call names no
        // culture, and the storefront sends an address without one there too.
        PrimaryCulture: appData?.Cultures?.Default?.Code ?? null,
        // The application's default currency - Cultures' counterpart,
        // Currencies.Default. A product carries no currency of its own: Norce
        // prices it in the call's currencyId, and in this one when the call
        // names none, which no call from this BFF does.
        Currency: appData?.Currencies?.Default?.Code ?? null
    };
}

app.get('/api/application', async (req, res) => {
    if (useMockData) {
        const data = readJson('cultures.json', res);
        if (data) {
            const application = shapeApplication(data);
            if (application) {
                res.json(application);
            } else {
                console.error('Unexpected shape in mockdata/cultures.json');
                res.status(500).json({ error: 'Unexpected application shape' });
            }
        }
        return;
    }

    const queryParams = new URLSearchParams({ 
        format: 'json',
        applicationId: apiConfig.application_id,
    }).toString();

    const url = `${apiConfig.api_base}${apiConfig.metadata_service}/GetApplication?${queryParams}`; 
    const cacheKey = `application`;

    try {
        const appData = await fetchData(url, cacheKey);
        const application = shapeApplication(appData);

        if (application) {
            res.json(application);
        } else {
            console.error('Unexpected response shape from GetApplication:', appData);
            res.status(500).json({ error: 'Unexpected application shape' });
        }
    } catch (error) {
        console.error('Failed to fetch application:', error.message);
        res.status(500).json({ error: 'Failed to fetch application data' });
    }
});

// Demo-only: the storefront theme (brand colour, logo font, logo). Not part of
// what this app teaches and not a pattern to copy - see theme.js for why.
require('./theme')(app, { apiConfig, fetchData, readJson, useMockData, cacheDuration, dataDir });

// Basket rows carry the merchant's costs too, one of them under another name:
// Cost is the purchase cost (CostPurchase on the product) and CostUnit is the
// unit cost. They come out for the same reason as in withoutCosts above. Only
// the live answers need it - mockBasket.js builds its rows without them.
function basketWithoutCosts(basket) {
    if (!Array.isArray(basket?.Items)) return basket;

    return { ...basket, Items: basket.Items.map(({ Cost, CostUnit, ...item }) => item) };
}

// A basket POST has to be JSON. A form on another site can post here too, and
// the browser would keep the cookie from the answer to POST /api/basket: the
// shopper's basket swapped for a new, empty one. A form cannot send JSON, so
// this one check stops it. PUT and DELETE need none: a form cannot send those.
app.post(['/api/basket', '/api/basket/items'], (req, res, next) => {
    if (req.is('application/json')) {
        next();
        return;
    }
    res.status(415).json({ error: 'A basket call must be sent as JSON' });
});

// Norce Shopping Service — get the shopper's basket
app.get('/api/basket', async (req, res) => {
    const basketId = basketIdFrom(req);

    // No basket is an answer, not an error: the storefront asks on every page
    // load, and most visitors have none yet.
    if (!basketId) {
        res.json(null);
        return;
    }

    try {
        if (useMockData) {
            res.json(mockBasket.get());
            return;
        }

        const queryParams = basketParams(req, { id: basketId });
        const url = `${apiConfig.api_base}${apiConfig.shopping_service}/GetBasket?${queryParams}`;

        const basketData = await fetchDataNoCache(url);

        // Norce answers null for a basket it does not have, and IsEditable
        // false for one that "is no longer a basket", as its reference puts
        // it: paid for or cancelled. Either way the shopper has no basket to
        // go on with, so the BFF forgets it and the next add creates a new one.
        if (!basketData?.IsEditable) {
            forgetBasket(req, res);
            res.json(null);
            return;
        }

        res.json(basketWithoutCosts(basketData));
    } catch (error) {
        basketFailed(res, 'Failed to fetch basket', error);
    }
});

// Norce Shopping Service - create a new basket
app.post('/api/basket', async (req, res) => {
    // One shape and one normalisation for both modes. Mock read items/Items
    // while live also accepted basket.Items, and only live went through
    // toBasketItem - so the same request created different baskets depending
    // on the mode, and a fixture that behaves differently from the real thing
    // teaches the wrong lesson.
    const seedItems = req.body?.basket?.Items ?? req.body?.Items ?? req.body?.items;
    const basketBody = {
        Items: (Array.isArray(seedItems) ? seedItems : []).map(toBasketItem).filter(Boolean)
    };

    if (!basketBody.PaymentMethodId && apiConfig.nco_payment_method_id) {
        basketBody.PaymentMethodId = Number(apiConfig.nco_payment_method_id);
    }
    if (!basketBody.DeliveryMethodId && apiConfig.nco_delivery_method_id) {
        basketBody.DeliveryMethodId = Number(apiConfig.nco_delivery_method_id);
    }

    try {
        if (useMockData) {
            const basket = mockBasket.create(basketBody.Items);
            rememberBasket(req, res, basket.Id);
            res.json(basket);
            return;
        }

        // ipAddress is the shopper's address as Express sees it. Behind a proxy
        // that is the proxy's own, until Express is told to trust it (the
        // `trust proxy` setting).
        const queryParams = basketParams(req, {
            ipAddress: req.ip || '127.0.0.1',
            createdBy: basketCreatedBy
        });
        const url = `${apiConfig.api_base}${apiConfig.shopping_service}/CreateBasket?${queryParams}`;

        // A basket the shopper already had is left in Norce as it is. From here
        // on the cookie names the new one - but only a basket Norce answered
        // with: a cookie without a real id would fail every call after it.
        const basketData = await sendData('post', url, basketBody);
        if (!basketData?.Id) throw new Error('CreateBasket answered without a basket id');
        rememberBasket(req, res, basketData.Id);
        res.json(basketWithoutCosts(basketData));
    } catch (error) {
        basketFailed(res, 'Failed to create basket', error);
    }
});

// Forget the basket. No Norce call: the basket stays in Norce as it is, and
// the next add creates a new one with CreateBasket. That is how a shopper
// starts over. Deleting the rows to empty a basket is the wrong tool for it:
// a call per row, and it does nothing to a basket that has become an order.
app.delete('/api/basket', (req, res) => {
    forgetBasket(req, res);
    res.json(null);
});

// Norce Shopping Service — add item to basket
app.post('/api/basket/items', async (req, res) => {
    const basketId = basketIdFrom(req);
    const itemBody = toBasketItem(req.body?.item ?? req.body);

    if (!basketId) {
        noBasket(res);
        return;
    }
    if (!itemBody) {
        res.status(400).json({ error: 'PartNo is required' });
        return;
    }

    try {
        if (useMockData) {
            res.json(mockBasket.insertItem(itemBody.PartNo, itemBody.Quantity));
            return;
        }

        const queryParams = basketParams(req, { basketId, createdBy: basketCreatedBy });
        const url = `${apiConfig.api_base}${apiConfig.shopping_service}/InsertBasketItem?${queryParams}`;

        const basketData = await sendData('post', url, itemBody);
        res.json(basketWithoutCosts(basketData));
    } catch (error) {
        basketFailed(res, 'Failed to insert basket item', error);
    }
});

// Norce Shopping Service — update basket item quantity
app.put('/api/basket/items/:itemId', async (req, res) => {
    const basketId = basketIdFrom(req);

    // The row is the one the route names, never one named in the body:
    // honouring a body Id let PUT /items/10 with {"Id": 11} update row 11.
    // PartNo has to come along all the same. Norce finds the row by its Id and
    // does not move it to another article, but it answers 500 "Basket item
    // must have PartNo." when the item has none. The quantity is normalised in
    // toBasketItem, in both modes: 1 rather than Infinity, which serialises as
    // null and makes the row unreadable.
    const item = toBasketItem(req.body?.item ?? req.body);

    if (!basketId) {
        noBasket(res);
        return;
    }
    if (!item) {
        res.status(400).json({ error: 'PartNo is required' });
        return;
    }

    try {
        if (useMockData) {
            res.json(mockBasket.updateItem(req.params.itemId, item.Quantity));
            return;
        }

        const queryParams = basketParams(req, { basketId });
        const url = `${apiConfig.api_base}${apiConfig.shopping_service}/UpdateBasketItem?${queryParams}`;

        const basketData = await sendData('post', url, { Id: Number(req.params.itemId), ...item });
        res.json(basketWithoutCosts(basketData));
    } catch (error) {
        basketFailed(res, 'Failed to update basket item', error);
    }
});

// Norce Shopping Service — remove item from basket
app.delete('/api/basket/items/:lineNo', async (req, res) => {
    const basketId = basketIdFrom(req);

    if (!basketId) {
        noBasket(res);
        return;
    }

    try {
        if (useMockData) {
            res.json(mockBasket.deleteItem(req.params.lineNo));
            return;
        }

        const queryParams = basketParams(req, { basketId, lineNo: req.params.lineNo });
        const url = `${apiConfig.api_base}${apiConfig.shopping_service}/DeleteBasketItem?${queryParams}`;

        const basketData = await sendData('post', url, null);
        res.json(basketWithoutCosts(basketData));
    } catch (error) {
        basketFailed(res, 'Failed to delete basket item', error);
    }
});

// Checkout configuration is tenant-specific and cannot be derived from the
// application id. In live mode a missing value used to fall through to the
// fixtures, so the endpoint answered 200 with another tenant's order - the same
// silent substitution that mock mode no longer makes. Say what is missing.
function ncoNotConfigured(res) {
    const missing = ['NCO_BASE', 'NCO_TOKEN', 'NCO_MERCHANT', 'NCO_CHANNEL', 'NCO_PAYMENT_METHOD_ID']
        .filter((name) => !process.env[name]);
    if (!missing.length) return false;

    res.status(503).json({
        error: 'Checkout is not configured',
        missing,
        hint: 'Set these in bff/.env for the tenant you are pointing at, or set MOCK_DATA=true to work from the fixtures.'
    });
    return true;
}

// The order and payment ids in a checkout route's path, ready to be written
// into an NCO address - or null, after answering 400.
//
// Express decodes a route parameter, so an id sent as `a%2F..%2Fx` arrives as
// `a/../x`, and written into the address as it is, it would send the call to
// another path on the NCO host, with the merchant's NCO token on it. So every
// id is encoded as one path segment. Encoding is not enough for `.` and `..`:
// they are left as they are and still read as "this" and "the parent" path,
// so those are refused. NCO does not document the shape of its ids beyond
// that (orders look like `optMiTyP`), so nothing stricter is guessed here.
//
// Checked in both modes, so that the fixtures do not accept a request the real
// route refuses.
function ncoIdsFrom(req, res) {
    const ids = {};
    for (const [name, value] of Object.entries(req.params)) {
        if (!value || value === '.' || value === '..') {
            res.status(400).json({ error: `Invalid ${name}` });
            return null;
        }
        ids[name] = encodeURIComponent(value);
    }
    return ids;
}

// NCO - initiate a checkout order from the shopper's basket
//
// The BFF builds the order request itself. The browser sends nothing but the
// culture, in the query as on the basket routes, and the basket is the one in
// the signed cookie - see "Which basket a request is about". The request body
// used to go on to Norce as it came, and the Norce adapter reads more from it
// than a basket: priceListSeed, currency and country too. Forwarded, a
// priceListSeed would let the browser pick the price list its order is priced
// by - the same hole as a price in a basket call, see toBasketItem.
app.post('/api/checkout/initiate', async (req, res) => {
    // Checked in both modes, so that the fixtures do not accept a request the
    // real route refuses.
    const basketId = basketIdFrom(req);
    if (!basketId) {
        noBasket(res);
        return;
    }

    if (useMockData) {
        const data = readJson('checkout-initiate.json', res);
        if (data) {
            res.json(data);
        }
        return;
    }
    if (ncoNotConfigured(res)) return;

    const { culture } = req.query;

    try {
        // The order's currency is the basket's own, as Norce has it. Sent
        // without one, the adapter would price the order in the application's
        // default currency instead. The basket is read through basketParams,
        // like every other basket call, so that its context has one source.
        const queryParams = basketParams(req, { id: basketId });
        const basket = await fetchDataNoCache(`${apiConfig.api_base}${apiConfig.shopping_service}/GetBasket?${queryParams}`);
        if (!basket?.Id) {
            res.status(404).json({ error: 'Basket not found' });
            return;
        }

        const url = `${apiConfig.nco_base}${apiConfig.nco_norce_adapter}/api/v1/orders`;
        const orderData = await sendNcoData('post', url, {
            cartReference: basket.Id,
            currency: basket.CurrencyCode,
            ...(culture && { culture })
        });
        res.json(orderData);
    } catch (error) {
        failWith(res, 'Failed to initiate checkout', error);
    }
});

// NCO Non-PSP adapter - create a payment (skips external payment provider)
app.post('/api/checkout/nonpsp/orders/:orderId/payments', async (req, res) => {
    const ids = ncoIdsFrom(req, res);
    if (!ids) return;

    if (useMockData) {
        const data = readJson('checkout-payment.json', res);
        if (data) {
            res.json(data);
        }
        return;
    }
    if (ncoNotConfigured(res)) return;

    const { orderId } = ids;
    const url = `${apiConfig.nco_base}${apiConfig.nco_nonpsp_adapter}/api/checkout/v1/orders/${orderId}/payments`;

    try {
        const paymentData = await sendNcoData('post', url, req.body || {});
        res.json(paymentData);
    } catch (error) {
        failWith(res, 'Failed to create non-PSP payment', error);
    }
});

// NCO Non-PSP adapter - update payment details
app.put('/api/checkout/nonpsp/orders/:orderId/payments/:paymentId', async (req, res) => {
    const ids = ncoIdsFrom(req, res);
    if (!ids) return;

    if (useMockData) {
        const data = readJson('checkout-payment.json', res);
        if (data) {
            res.json(data);
        }
        return;
    }
    if (ncoNotConfigured(res)) return;

    const { orderId, paymentId } = ids;
    const url = `${apiConfig.nco_base}${apiConfig.nco_nonpsp_adapter}/api/checkout/v1/orders/${orderId}/payments/${paymentId}`;

    try {
        const paymentData = await sendNcoData('put', url, req.body || {});
        res.json(paymentData);
    } catch (error) {
        failWith(res, 'Failed to update non-PSP payment', error);
    }
});

// NCO Non-PSP adapter - complete the payment and finalize the order
//
// Once the order is placed its basket is no longer a basket, so the BFF forgets
// it, as "Start new basket" does: the next add creates a new one with
// CreateBasket. Nothing in Norce is changed or deleted - a placed order's
// basket cannot be.
//
// Only a request that brings the basket cookie forgets it. A form posted here
// from another site brings none, since the cookie is sameSite 'lax', so it
// cannot use this route to reset a shopper's basket.
app.post('/api/checkout/nonpsp/orders/:orderId/payments/:paymentId/complete', async (req, res) => {
    const ids = ncoIdsFrom(req, res);
    if (!ids) return;

    const hasBasket = Boolean(basketIdFrom(req));

    if (useMockData) {
        const data = readJson('checkout-complete.json', res);
        if (data) {
            if (hasBasket) forgetBasket(req, res);
            res.json(data);
        }
        return;
    }
    if (ncoNotConfigured(res)) return;

    const { orderId, paymentId } = ids;
    const url = `${apiConfig.nco_base}${apiConfig.nco_nonpsp_adapter}/api/checkout/v1/orders/${orderId}/payments/${paymentId}/complete`;

    try {
        const paymentData = await sendNcoData('post', url, req.body || {});
        if (hasBasket) forgetBasket(req, res);
        res.json(paymentData);
    } catch (error) {
        failWith(res, 'Failed to complete non-PSP payment', error);
    }
});

// NCO Order API - update billing address on checkout order
app.put('/api/checkout/orders/:orderId/customer/billing', async (req, res) => {
    const ids = ncoIdsFrom(req, res);
    if (!ids) return;

    if (useMockData) {
        const data = readJson('checkout-billing.json', res);
        if (data) {
            res.json(data);
        }
        return;
    }
    if (ncoNotConfigured(res)) return;

    const { orderId } = ids;
    const url = `${apiConfig.nco_base}${apiConfig.nco_order_api}/api/v0/checkout/orders/${orderId}/customer/billing`;

    try {
        const billingData = await sendNcoData('put', url, req.body || {});
        res.json(billingData);
    } catch (error) {
        failWith(res, 'Failed to update billing details', error);
    }
});

// NCO Order API - update shipping address on checkout order
app.put('/api/checkout/orders/:orderId/customer/shipping', async (req, res) => {
    const ids = ncoIdsFrom(req, res);
    if (!ids) return;

    if (useMockData) {
        const data = readJson('checkout-shipping.json', res);
        if (data) {
            res.json(data);
        }
        return;
    }
    if (ncoNotConfigured(res)) return;

    const { orderId } = ids;
    const url = `${apiConfig.nco_base}${apiConfig.nco_order_api}/api/v0/checkout/orders/${orderId}/customer/shipping`;

    try {
        const shippingData = await sendNcoData('put', url, req.body || {});
        res.json(shippingData);
    } catch (error) {
        failWith(res, 'Failed to update shipping details', error);
    }
});

// Routes are registered above; start listening last so the file reads
// top-to-bottom: config, helpers, product endpoints, basket, checkout.
app.listen(port, () => {
    console.log(`BFF server listening at http://localhost:${port}`);
});
