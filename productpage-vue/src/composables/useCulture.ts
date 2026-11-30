import { ref } from 'vue';

// The culture of the page on screen. The address is where it lives - the router
// sets it here on every navigation (see router/index.js), and nothing else
// should. Empty until the first navigation has happened.
//
// It used to be kept in localStorage instead, which made the culture a property
// of the browser rather than of the address: a product link opened in another
// culture than it was made in found nothing, because unique names are per
// culture.
const culture = ref<string>('');

// Whether the last navigation came from the language selector. Its address
// still carries the unique name from the old culture, so the product page has
// to look up the name in the new one. Back and Forward restore an address
// whose name already belongs to its culture, and must be loaded as written:
// a lookup there reads the old culture's product and can name another variant.
// The selector marks its navigation just before it starts, and the router
// settles every navigation when it is done, so the mark lasts for one only.
let selectorPending = false;
let lastFromSelector = false;

export function useCulture() {
  const updateCulture = (newCulture: string) => {
    culture.value = newCulture;
  };

  return {
    culture,
    updateCulture,
    markSelectorSwitch: () => { selectorPending = true; },
    settleNavigation: () => { lastFromSelector = selectorPending; selectorPending = false; },
    lastNavigationFromSelector: () => lastFromSelector,
  };
}
