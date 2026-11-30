<script setup lang="ts">
import { ref, computed, provide, onMounted, inject, watch, Ref } from 'vue'
import { RouterView, RouterLink, useRoute, useRouter } from 'vue-router'
import api, { setBffHealthCallback } from '@/services/api'
import LanguageSelector from '@/components/LanguageSelector.vue'
import { useCulture } from '@/composables/useCulture'
import { setMediaClient } from '@/composables/useHelpers'
import { useBasket } from '@/composables/useBasket'
import CartDrawer from '@/components/CartDrawer.vue'
import { useTheme } from '@/composables/useTheme'
import BrandMark from '@/components/BrandMark.vue'

// Debug overlay - shows API errors during development
type DebugError = { context: string; message: string };

const visible = ref(false);
const errors = ref<DebugError[]>([]);

function showDebugPopup(errorList: DebugError[]) {
  errors.value = errorList;
  visible.value = true;
}

function closeDebugPopup() {
  visible.value = false;
  errors.value = [];
}

// Provided as a plain object, so consumers call debugPopup.show(...) directly.
// It used to be consumed as debugPopup.value.show(...), which silently did
// nothing because .value was always undefined on a plain object.
provide('debugPopup', {
  show: showDebugPopup,
});

const bffStatus = ref<'ok' | 'error'>('ok');

interface Culture {
  Id: number;
  Name: string;
  Code: string;
}

const cultures = ref<Culture[]>([]);
// The storefront's own name, straight from GetApplication.
const applicationName = ref<string>('');
const { culture: globalCulture } = useCulture();
const isCultureInitialized = inject('isCultureInitialized') as Ref<boolean>;
const { itemCount, toggleDrawer, initFromStorage } = useBasket();
const route = useRoute();
const router = useRouter();

// The address without its first segment, the culture: /sv-SE/product/x and
// /en-GB/product/x are the same page. See the RouterView below.
const pageKey = computed(() => route.path.replace(/^\/[^/]*/, ''));

// Demo-only storefront theme - not part of the lesson, see useTheme.ts.
// Loaded after the application (the logo needs the media client id) and again
// on every culture switch.
const { loadTheme } = useTheme();
watch(globalCulture, () => { loadTheme(); });

onMounted(async () => {
  // Register BFF health callback
  setBffHealthCallback((status) => {
    bffStatus.value = status;
  });

  // Not awaited, and still not, even though the client now has a timeout: the
  // basket has no business deciding when the storefront renders. Awaiting it left
  // isCultureInitialized false until the restore came back, so a slow basket meant
  // no product view at all. Not awaiting it means the cart badge fills in late.
  initFromStorage();

  try {
    const { data } = await api.getApplication();

    applicationName.value = data?.Name ?? '';
    // Images are served per client, so the CDN follows whichever application
    // the BFF is pointed at.
    setMediaClient(data?.ClientId);
    if (applicationName.value) {
      document.title = applicationName.value;
    }

    if (Array.isArray(data?.Cultures)) {
      // Normalise casing - mock fixtures and the live service have differed here
      cultures.value = data.Cultures.map((c: any) => ({
        Id: c.Id ?? c.id,
        Name: c.Name ?? c.name,
        Code: c.Code ?? c.culture ?? c.code
      }));

      // The address can name a culture this application does not offer - a
      // typo, or a link from another application. Norce would not object: it
      // answers an unknown culture with 200 and the default texts. So the
      // storefront checks, and moves to the primary culture, the same one an
      // address without a culture gets (see router/index.js).
      const current = globalCulture.value;
      const valid = cultures.value.find(c => c.Code === current);
      if (!valid && data.PrimaryCulture) {
        // The query goes along, as in the language selector: ?variant= on a
        // product page.
        await router.replace({ params: { culture: data.PrimaryCulture }, query: route.query });
      }
    } else {
      console.error('GetApplication returned no culture list:', data);
      cultures.value = [];
    }
  } catch (error) {
    console.error('Failed to fetch application:', error);
    cultures.value = [];
  } finally {
    isCultureInitialized.value = true;
  }

  loadTheme();
});
</script>

<template>
  <header>
    <div class="container header-content">
      <!-- The storefront name comes from GetApplication; the translated
           string is only a fallback for before it has loaded. The link is a
           path rather than the named route, because the header renders even
           when there is no culture yet (see main.js), and the named route
           cannot be built without one. Plain / then tries again. -->
      <RouterLink :to="`/${globalCulture}`" class="brand">
        <BrandMark :name="applicationName || $t('header.brand')" />
      </RouterLink>
      <div class="right-content">
        <LanguageSelector :cultures="cultures" v-if="cultures.length > 0" />
        <button class="cart-button" @click="toggleDrawer">
          {{ $t('cart.button') }}
          <span v-if="itemCount" class="cart-badge">{{ itemCount }}</span>
        </button>
      </div>
    </div>
  </header>

  <div v-if="bffStatus === 'error'" class="bff-error-banner">
    {{ $t('bff.errorMessage') }}
  </div>

  <!-- Keyed on the page: another product is another page, so Vue builds it
       from scratch - no variant, gallery or lightbox state left over from the
       last one. Vue Router reuses the component when only a param changes, and
       keyed on culture alone, clicking a related product changed the URL and
       nothing else. The culture is left out of the key: a language switch is
       the same page, and each view says itself what it does on one (see the
       culture watchers in the views). The product page needs that - it has to
       look up the product's unique name in the new language before it can
       move there. -->
  <RouterView :key="pageKey" />
  <CartDrawer />

  <div v-if="visible" class="debug-popup">
    <div class="debug-popup-content">
      <button @click="closeDebugPopup" class="close-button">&times;{{ $t('debugPopup.close') }}</button>
      <h2>{{ $t('debugPopup.title') }}</h2>
      <ul>
        <li v-for="(error, index) in errors" :key="index">
          <strong>{{ $t('debugPopup.context.' + error.context) }}:</strong> {{ error.message }}
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
@import './App.css';

.header-content {
  display: flex;
  gap: 1rem;
  justify-content: space-between;
  align-items: center;
  padding-top: 1rem;
  padding-bottom: 1rem;
}

/* On a phone or tablet the language selector and the cart may drop below the
   name when the two do not fit side by side, rather than squeezing it. A
   short name keeps them on the right. On a wider screen a long name wraps
   onto two lines instead, and the controls stay on the right. 800px is the
   same breakpoint as the filter toggle in ProductListView. */
@media (max-width: 800px) {
  .header-content {
    flex-wrap: wrap;
  }
}

.right-content {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.bff-error-banner {
  background-color: #ffdddd;
  color: #d8000c;
  padding: 10px;
  text-align: center;
  font-weight: bold;
  border-bottom: 1px solid #d8000c;
}
</style>
