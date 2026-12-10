// Helper functions for working with Norce product data.

interface FileLike {
    Key?: string | null;
    Path?: string | null;
    Type?: number;
    Name?: string;
    ImageAltText?: string;
    VariantImageAltText?: string;
}

// Norce media CDN. Each client has a media host of its own, named by its slug:
//   https://<client-slug>.<environment>.cdn-norce.tech/<fileKey>
// Production has no environment segment: https://<client-slug>.cdn-norce.tech.
//
// The host is configuration, VITE_MEDIA_CDN_HOST in productpage-vue/.env, as
// the API host is in bff/.env. It cannot be worked out from the application:
// GetApplication names the client by Id, Key and Name, not by its slug.
//
// Norce Admin can show another address for the same media,
// media.<environment>.cdn-norce.tech/<clientId>/, which is what a client is
// set up with by default. Use the slug host whatever Admin shows: it is the
// form Norce documents.
const MEDIA_CDN_HOST: string = (import.meta.env.VITE_MEDIA_CDN_HOST ?? '').replace(/\/+$/, '');

// No default, as for APPLICATION_ID in the BFF: the host names one client, and
// a default would give everyone else 404 on every image, which looks like a
// data problem. So say what is missing instead.
//
// The same goes for the value this variable used to hold: the shared host
// alone, media.<environment>.cdn-norce.tech, with the client id added here.
// productpage-vue/.env is not in Git, so a file from then is still on disk,
// and the shared host finds no file without the id. With the id after it the
// address serves, and is left alone.
const isSharedHostAlone = /^https?:\/\/media\.([a-z0-9-]+\.)?cdn-norce\.tech$/i.test(MEDIA_CDN_HOST);

if (!MEDIA_CDN_HOST || isSharedHostAlone) {
    console.error(
        (isSharedHostAlone
            ? `VITE_MEDIA_CDN_HOST is ${MEDIA_CDN_HOST}, the shared host, which finds no image without a client id. `
            : 'VITE_MEDIA_CDN_HOST is not set, so images have no address. ') +
        "Set it to your client's own media host in productpage-vue/.env, " +
        'https://<client-slug>.<environment>.cdn-norce.tech, and restart the ' +
        'frontend. See productpage-vue/.env.example.'
    );
}

// The key is the file's unique identifier in Norce media storage. The query
// string controls transforms (e.g. ?h=640 for height).
export const cdnImg = (key: string, q: string = ''): string =>
    MEDIA_CDN_HOST ? `${MEDIA_CDN_HOST}/${key}${q}` : '';

// Norce's file type for an embedded file: a link, such as a YouTube address.
// The other file types are formats kept in Norce media storage.
export const EMBEDDED_TYPE = 6;

// A file's address. A file in Norce media storage is addressed by its Key, on
// the media host. Only an embedded file has its address in Path, and no Key.
// On any other file Path is not an address: it can be empty, or hold a file
// name, since an import through Norce Connect sets it to the name of the file
// it downloaded. Norce marks Path obsolete in favour of Key.
export const fileUrl = (f: FileLike): string => {
    if (f.Key) return cdnImg(f.Key);
    return f.Type === EMBEDDED_TYPE ? f.Path ?? '' : '';
};

// Norce returns dates in Microsoft JSON format: "/Date(1234567890000)/"
// The culture is a parameter for the same reason as in formatMoney: a hard-coded
// locale leaves Swedish dates on an English page.
export const parseNorcedate = (
    msJson: string | null | undefined,
    culture: string = 'sv-SE',
): string => {
    if (!msJson) return '-';
    const match = msJson.match(/\d+/);
    if (!match) return '-';
    return new Date(Number(match[0])).toLocaleDateString(culture, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
    });
};

// Money formatting. The culture the user picked decides the number format and
// the currency decides the symbol - never hard-code either, in an app whose
// whole point is partly multi-culture support. The currency is the basket's
// CurrencyCode, or for a product price the application's default currency (see
// shapeApplication in bff/index.js): a product carries no currency of its own.
// Until the application has answered there is no currency, and the amount is
// shown as a plain number rather than in a currency it may not be.
export const formatMoney = (
    value: number | null | undefined,
    currencyCode: string | null | undefined,
    culture: string,
    fractionDigits?: number,
): string =>
    (value ?? 0).toLocaleString(culture || undefined, {
        ...(currencyCode ? { style: 'currency', currency: currencyCode } : {}),
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits,
    });

// Norce returns text as it is stored, and a name can be stored with HTML
// entities in it: Norce Open Demo has "Husqvarna 550 XPG Mark II motorsåg
// 13&quot;". Vue escapes {{ }} and bound attributes, so the entity would show
// as written. This decodes the entities and nothing else: `<` is escaped
// first, so that a literal "<XL>" in a name stays text instead of being read
// as an element and dropped. DOMParser builds an inert document: nothing in it
// runs or loads.
export const decodeEntities = (text: string | null | undefined): string =>
    text && text.includes('&')
        ? new DOMParser().parseFromString(text.replace(/</g, '&lt;'), 'text/html').documentElement.textContent ?? text
        : text ?? '';

export const getAlt = (obj: FileLike, fallback: string = ''): string =>
    decodeEntities(obj.ImageAltText || obj.VariantImageAltText || obj.Name || fallback);
