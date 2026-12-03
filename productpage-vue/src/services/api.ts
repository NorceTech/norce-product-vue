// API client for the BFF. All calls go through /api/* on the same origin.
// An Axios interceptor appends the current culture to the query of every
// request (except /application, which is what says which cultures there are).
// The basket calls get it the same way as the reads: the BFF takes the culture
// from the query and nothing else about the basket's context from the browser.

import axios from 'axios';
import type { ProductPageData } from '@/types';

let currentCulture: string = 'en-US';
let bffHealthCallback: ((status: 'ok' | 'error') => void) | null = null;

const apiClient = axios.create({
  baseURL: '/api',
  // Without this a request can hang for as long as the browser allows, and every
  // structure built on top inherits the hang: an awaited basket restore blocked
  // the storefront from rendering at all, and moving it into the mutation queue
  // only moved the symptom - a restore that never settles leaves the queue stuck
  // and no item can be added for the rest of the session. A request that ends,
  // one way or the other, is what makes both of those merely slow.
  timeout: 15000,
});

apiClient.interceptors.request.use(config => {
  if (config.url && !config.url.includes('/application')) {
    config.params = {
      ...config.params,
      culture: currentCulture,
    };
  }
  return config;
});

// Track BFF health - shows a warning banner in App.vue on network/500 errors
apiClient.interceptors.response.use(
  response => {
    if (bffHealthCallback) {
      bffHealthCallback('ok'); // If successful, set status to ok
    }
    return response;
  },
  error => {
    if (bffHealthCallback) {
      // Only a missing response means the BFF is unreachable. A 5xx means it
      // answered - usually an upstream Norce call failed - and reporting that
      // as "backend is down" sends you looking in the wrong place.
      const unreachable = axios.isAxiosError(error) && !error.response;
      bffHealthCallback(unreachable ? 'error' : 'ok');
    }
    return Promise.reject(error);
  }
);

export const setCulture = (culture: string) => {
  currentCulture = culture;
};

export const setBffHealthCallback = (callback: (status: 'ok' | 'error') => void) => {
  bffHealthCallback = callback;
};

export default {
  // Product, promotions, relations and flags in one call - the BFF decides
  // which Norce calls can run in parallel, see /api/productpage in bff/index.js.
  getProductPage(uniqueName: string) {
    return apiClient.get<ProductPageData>(`/productpage/${uniqueName}`);
  },
  // The product's unique name in the current culture. Unique names differ per
  // culture and the Id does not, so a language switch goes through the Id.
  // `variant: true` asks for that variant's own name rather than the product's.
  getUniqueName(productId: number, options: { variant?: boolean } = {}) {
    // variantId: only when a variant was asked for and has no name in this
    // culture, so uniqueName is the product's - see /api/uniquename.
    return apiClient.get<{ uniqueName: string; variantId?: number }>(`/uniquename/${productId}`, {
      params: options.variant ? { variant: true } : undefined,
    });
  },
  getProducts(params: Record<string, string>) {
    return apiClient.get('/products', { params });
  },
  getProductFilters(params: Record<string, string>) {
    return apiClient.get('/productfilters', { params });
  },
  getApplication() {
    return apiClient.get('/application');
  },
  // No basket call says which basket. The BFF keeps the basket id in a cookie
  // it signs, and the browser sends that cookie along by itself - see
  // "Which basket a request is about" in bff/index.js.
  getBasket() {
    return apiClient.get('/basket');
  },
  createBasket(payload: any) {
    return apiClient.post('/basket', payload);
  },
  // The BFF forgets the basket; nothing is deleted in Norce.
  forgetBasket() {
    return apiClient.delete('/basket');
  },
  addBasketItem(payload: any) {
    return apiClient.post('/basket/items', payload);
  },
  updateBasketItem(itemId: string | number, payload: any) {
    return apiClient.put(`/basket/items/${itemId}`, payload);
  },
  deleteBasketItem(lineNo: string | number) {
    return apiClient.delete(`/basket/items/${lineNo}`);
  },
  // No body: the culture goes in the query, as on every call, and the basket
  // is the one in the BFF's cookie. The BFF builds the rest of the NCO order
  // request, so that the browser cannot add a price list or a currency to it.
  initiateCheckout() {
    return apiClient.post('/checkout/initiate');
  },
  createNonPspPayment(orderId: string, payload?: any) {
    return apiClient.post(`/checkout/nonpsp/orders/${orderId}/payments`, payload ?? {});
  },
  updateNonPspPayment(orderId: string, paymentId: string, payload: any) {
    return apiClient.put(`/checkout/nonpsp/orders/${orderId}/payments/${paymentId}`, payload);
  },
  completeNonPspPayment(orderId: string, paymentId: string) {
    return apiClient.post(`/checkout/nonpsp/orders/${orderId}/payments/${paymentId}/complete`);
  },
  updateCheckoutBilling(orderId: string, payload: any) {
    return apiClient.put(`/checkout/orders/${orderId}/customer/billing`, payload);
  },
  updateCheckoutShipping(orderId: string, payload: any) {
    return apiClient.put(`/checkout/orders/${orderId}/customer/shipping`, payload);
  },
  // Demo-only, not a lesson endpoint and not a pattern for a storefront API -
  // see composables/useTheme.ts and bff/theme.js.
  getTheme() {
    return apiClient.get('/theme');
  },
};
