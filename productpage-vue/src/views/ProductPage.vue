<template>
  <main class="container" v-if="product">
    <nav class="text-sm mb-4">
      <router-link :to="{ name: 'ProductListView' }">{{ $t('productPage.shop') }}</router-link> /
      <span v-for="(c,i) in product.Categories" :key="c.Id">
        <template v-if="i"> / </template>{{ c.Value }}
      </span>
    </nav>

    <router-link :to="{ name: 'ProductListView' }" class="back-to-list-link">
      &lt; {{ $t('productPage.backToList') }}
    </router-link>

    <section id="productCard" class="card product-card product-grid">
      <div class="badge-row">
        <span v-if="currentItem?.Manufacturer?.Name" class="manufacturer-badge">
          {{ currentItem.Manufacturer.Name }}
        </span>

      </div>

      <div class="left-col">
        
        <section class="card product-info" style="min-width:260px">
          <h1>{{ decodeEntities(currentItem?.Name) }}</h1>
          <p class="subtitle">{{ currentItem?.SubHeader }}</p>
          <!-- None while the chips leave a facet open: by a variant's name the root
               carries that variant's PartNo, not one the chips show. -->
          <p v-if="!choiceOpen" class="text-sm mb-1">{{ $t('productPage.partNumber') }} {{ currentItem?.PartNo }}</p>

          <!-- The BFF sends only the flags that are badges (BADGE_FLAG_GROUPS);
               the ones this product or variant has are in its FlagIdSeed. -->
          <div class="flag-wrap">
            <span
                v-for="f in flags.filter(fl => currentItem?.FlagIdSeed?.split(',').includes(String(fl.Id)))"
                :key="f.Id"
                class="flag-badge">
              {{ f.Name }}
            </span>
          </div>

          
          <p class="text-sm mb-1" style="color:#666">
            {{ $t('productPage.from') }} <slot name="fromPrice"></slot>
          </p>

          <p class="mb-1" style="font-size:1.75rem;font-weight:700">
            {{ formatMoney(priceItem?.PriceIncVat, currency, globalCulture) }}
          </p>

          <p class="text-sm mb-2" style="color:#999;font-size:.85rem">
            {{ $t('productPage.includingVAT') }}
            {{ formatMoney(vatAmount, currency, globalCulture) }}
            {{ $t('productPage.vatAmountSuffix') }}
          </p>

          <!-- None while the chips leave a facet open either: the root's stock is
               the whole product's, next to a From price for the chips that are on. -->
          <p v-if="!choiceOpen" class="text-sm mb-2">
            {{ $t('productPage.inStock') }}
            <span class="in-stock">{{ currentItem?.OnHand?.Value }} {{ $t('productPage.stockUnit') }}</span>
            &nbsp;·&nbsp;
            {{ $t('productPage.nextDelivery') }} {{ parseNorcedate(currentItem?.OnHand?.NextDeliveryDate, globalCulture) }}
          </p>

          <button class="btn primary mt-2" @click="handleAddToBasket" :disabled="!canAddToBasket">
            {{ $t('productPage.addToBasket') }}
          </button>
        </section>
        

        <PromoStrip :promos="promotions" />

        <!-- Variant selector: faceted parametrics let the user pick Color, Size, etc.
             Shown while there is a buyable variant to go to - see showsSelector. -->
        <section v-if="showsSelector(variants, selection)" class="vs mt-4">
          <div class="vs__head">
            <h3 class="vs__title">{{ $t('productPage.chooseVariant') }}</h3>
            <!-- The way from one variant to any other: see rule 2 in variantSelection.ts. -->
            <button v-if="canClear(selection)" type="button" class="vs__clear" @click="clearChoices">
              {{ $t('productPage.clearChoices') }}
            </button>
          </div>

          <div v-for="f in variantFacets" :key="f.code" class="vs__row">
            <div class="vs__label">{{ f.name }}</div>

            <div class="vs__chips">
              <button
                  v-for="v in f.values" :key="v.key"
                  class="vs__chip"
                  :class="{ 'is-active': selection.choices[f.code] === v.key }"
                  :disabled="!canChoose(variants, selection, f.code, v.key)"
                  @click="setFacet(f.code, v.key)"
              >{{ v.key === NONE ? $t('productPage.noValue') : v.name }}</button>
            </div>
          </div>
          <p v-if="choiceOpen" class="vs__hint">{{ $t('productPage.chooseRemaining') }}</p>
        </section>
        
      </div>

      <!-- Product gallery: hero image + thumbnail strip -->
      <div class="gallery right-col">
        
        <div v-if="safeFiles[heroIndex]?.isVideo" class="hero-box">
          <div class="ratio-box">
            <iframe
                :src="embedUrl"
                :title="decodeEntities(currentItem?.Name ?? product?.Name)"
                frameborder="0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowfullscreen>
            </iframe>
          </div>
        </div>
        <div v-else class="hero-box">
          <button
            v-if="safeFiles[heroIndex]?.Key"
            type="button"
            class="hero-zoom"
            :aria-label="$t('productPage.zoomImage')"
            @click="openLightbox"
          >
            <img class="hero-img" :src="cdnImg(safeFiles[heroIndex].Key,'?h=640')" :alt="altHero" />
          </button>
          <div v-else class="hero-placeholder" />
        </div>

        <!-- Full-screen image viewer. Teleported to body so the fixed overlay
             is not clipped by the product grid. -->
        <teleport to="body">
          <div
            v-if="lightboxImage"
            class="lb"
            role="dialog"
            aria-modal="true"
            :aria-label="$t('productPage.imageViewer')"
          >
            <!-- A button, not a div, so dismissing works from the keyboard too -->
            <button
              class="lb__backdrop"
              type="button"
              :aria-label="$t('productPage.closeImage')"
              @click="closeLightbox"
            ></button>

            <figure class="lb__figure">
              <img
                class="lb__img"
                :src="cdnImg(lightboxImage.Key, '?h=1600')"
                :alt="getAlt(lightboxImage, currentItem?.Name ?? product?.Name ?? '')"
              />
              <figcaption v-if="lightboxImages.length > 1" class="lb__counter">
                {{ lightboxPosition }} / {{ lightboxImages.length }}
              </figcaption>
            </figure>

            <button
              ref="lightboxCloseEl"
              class="lb__btn lb__close"
              type="button"
              :aria-label="$t('productPage.closeImage')"
              @click="closeLightbox"
            >&times;</button>

            <template v-if="lightboxImages.length > 1">
              <button
                class="lb__btn lb__prev"
                type="button"
                :aria-label="$t('productPage.previousImage')"
                @click="stepLightbox(-1)"
              >&lsaquo;</button>
              <button
                class="lb__btn lb__next"
                type="button"
                :aria-label="$t('productPage.nextImage')"
                @click="stepLightbox(1)"
              >&rsaquo;</button>
            </template>
          </div>
        </teleport>

        <!-- Thumbnails -->
        <div class="thumbs">
          <img v-for="(f,i) in safeFiles" :key="f.Key"
               :src="f.isVideo ? f.Thumb : cdnImg(f.Key,'?h=80&w=80')"
               :alt="getAlt(f,currentItem?.Name ?? product?.Name ?? '')"
               :class="{active:i===heroIndex}"
               @click="swapGalleryImage(i)"/>
        </div>
      </div>
      
    </section>

    <section class="card" style="margin-top: 20px;">
      <h2>{{ $t('productPage.description') }}</h2>
      <div id="description" v-html="currentItem?.Description ?? product.Description" class="mt-8" />
      <!-- Spec grid: grouped parametrics (technical specifications) -->
      <section v-if="specGridGroups.length" class="mt-8">
        <div v-for="grp in specGridGroups" :key="grp.name" class="mb-4">
          <h2>{{ grp.name }}</h2>
          <table class="spec-table mt-2">
            <tbody>
            <tr v-for="pm in grp.items" :key="pm.Id">
              <td>{{ pm.Name }}</td>
              <td style="padding-left: 5px;"><strong>{{ pm.Value }}</strong></td>
            </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- One button per PDF, named by its Description - see documents. A
           section of its own, so a product without a spec grid keeps them. -->
      <section v-if="documents.length" class="mt-4">
        <button
            v-for="f in documents" :key="f.Key"
            type="button"
            @click="openDocument(f)"
            class="btn btn-outline mt-4"
            style="margin-right: .5rem"
        >
          {{ f.Description || $t('productPage.downloadPdf') }}
        </button>
      </section>
      

      <!-- Related products grid -->
      <section v-if="flatGroups.length" class="mt-8">
        <h2>{{ $t('productPage.relatedProducts') }}</h2>

        <div class="relations-outer mt-4">
          <div
              v-for="grp in flatGroups"
              :key="grp.Id"
              class="relation-group"
              :style="{
                '--span': Math.min(grp.Products.length || 1, 4),
                '--cols': Math.min(grp.Products.length || 1, 4)
              }"
          >
            <h3 class="mb-2">{{ grp.Name }}</h3>

            <div class="relation-products">
              <ProductCard
                v-for="p in grp.Products"
                :key="p.Id"
                :id="p.Id"
                :name="p.Name"
                :image-key="p.ImageKey"
                :price="p.PriceIncVat"
                :currency="currency"
                :locale="globalCulture"
                :href="p.UniqueName ? { name: 'ProductPage', params: { uniqueName: p.UniqueName } } : undefined"
                variant="relation"
              />
            </div>
          </div>
        </div>
      </section>
      
    </section>
  </main>

  <p v-else key="loader" class="container">{{ $t('productPage.loading') }}</p>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, onUnmounted, provide, watch, inject } from 'vue'
import type { Ref } from 'vue'
import PromoStrip from '@/components/PromoStrip.vue'
import ProductCard from '@/components/ProductCard.vue'

import {cdnImg, getAlt, parseNorcedate, fileUrl, formatMoney, decodeEntities, EMBEDDED_TYPE} from '@/composables/useHelpers'



import type { Product, Promotion, RelationGroup, Flag, FileItem } from '@/types'
import {
  NONE, canChoose, canClear, cheapestBuyable, choose, clearSelection, facetRows, isBuyable, isChoiceOpen,
  showsSelector, startSelection, variantInAddress, type Selection,
} from '@/lib/variantSelection'

type DebugPopup = { show: (errors: { context: string; message: string }[]) => void }

const product = ref<Product | null>(null)
// The chips that are on and the variant they name - see variantSelection.ts.
const selection = ref<Selection<Product>>({ choices: {}, variant: null })
const selectedVariant = computed(() => selection.value.variant)
const promotions = ref<Promotion[]>([])
const relations = ref<RelationGroup[]>([])
const flags = ref<Flag[]>([])
const debugPopup = inject<DebugPopup>('debugPopup');

const props = defineProps({
  // Both from the address. The culture is a prop here, not only the global
  // ref, so that the watcher below fires only while this page stays mounted -
  // see the comment there.
  culture: {
    type: String,
    required: true,
  },
  uniqueName: {
    type: String,
    required: true,
  },
});

const heroIndex = ref(0)
const currentItem = computed<Product | null>(() => selectedVariant.value ?? product.value)


function swapGalleryImage(i: number) {
  heroIndex.value = i
}

/* --- Full-screen image viewer ------------------------------------------- */

// Images only. A video entry keeps its inline iframe, which has its own
// fullscreen control, and letting it into the pager would make the "3 / 7"
// counter disagree with what you can actually page through.
const lightboxImages = computed(() => safeFiles.value.filter(f => !f.isVideo && f.Key))

const lightboxIndex = ref<number | null>(null)
const lightboxCloseEl = ref<HTMLButtonElement | null>(null)

const lightboxImage = computed(() =>
  lightboxIndex.value === null ? null : lightboxImages.value[lightboxIndex.value] ?? null
)

const lightboxPosition = computed(() => (lightboxIndex.value ?? 0) + 1)

function openLightbox() {
  const current = safeFiles.value[heroIndex.value]
  if (!current?.Key || current.isVideo) return

  // heroIndex counts into safeFiles, which may contain a video; translate it.
  const i = lightboxImages.value.findIndex(f => f.Key === current.Key)
  lightboxIndex.value = i >= 0 ? i : 0

  nextTick(() => lightboxCloseEl.value?.focus())
}

function closeLightbox() {
  // Leave the hero showing whatever image you stopped on.
  const current = lightboxImage.value
  if (current) {
    const i = safeFiles.value.findIndex(f => f.Key === current.Key)
    if (i >= 0) heroIndex.value = i
  }
  lightboxIndex.value = null
}

function stepLightbox(delta: number) {
  const total = lightboxImages.value.length
  if (!total || lightboxIndex.value === null) return
  // Wrap around - with a handful of images, hitting a dead end is just annoying.
  lightboxIndex.value = (lightboxIndex.value + delta + total) % total
}

function onLightboxKey(event: KeyboardEvent) {
  if (event.key === 'Escape') closeLightbox()
  else if (event.key === 'ArrowRight') stepLightbox(1)
  else if (event.key === 'ArrowLeft') stepLightbox(-1)
}

watch(lightboxImage, (image) => {
  if (image) {
    window.addEventListener('keydown', onLightboxKey)
    document.body.style.overflow = 'hidden'
  } else {
    window.removeEventListener('keydown', onLightboxKey)
    document.body.style.overflow = ''
  }
})

// Navigating away with the viewer open would otherwise leave the body unable
// to scroll and the key handler attached.
onUnmounted(() => {
  window.removeEventListener('keydown', onLightboxKey)
  document.body.style.overflow = ''
})

// A file's Type is its format, one of Norce's predefined file types: 1 jpg,
// 2 gif, 8 png, 3 pdf, 6 embedded (a link, such as a YouTube address), and a
// few more the browser cannot show, such as tif and eps. The gallery takes the
// three image formats, the same three Norce itself counts as images. What a
// file is for - front image, data sheet - is its Id instead, which names a file
// type the client defines (ListFileTypeIds).
const IMAGE_TYPES = [1, 2, 8]
const PDF_TYPE = 3

const pfiles = computed(() => {
  const v = selectedVariant.value?.Files?.filter(f => IMAGE_TYPES.includes(f.Type))
  if (v && v.length) return v
  return product.value?.Files?.filter(f => IMAGE_TYPES.includes(f.Type)) ?? []
})

const video = computed(() =>
    selectedVariant.value?.Files?.find(f => f.Type === EMBEDDED_TYPE)
    ?? product.value?.Files?.find(f => f.Type === EMBEDDED_TYPE)
    ?? null
)


// Extract YouTube video ID and build privacy-friendly embed URL
const embedUrl = computed(() => {
  const raw = video.value?.Path ?? ''

  let id = ''
  if (raw.includes('youtu.be/'))        id = raw.split('youtu.be/')[1].split(/[?&#]/)[0]
  else if (raw.includes('watch?v='))    id = raw.split('watch?v=')[1].split(/[?&#]/)[0]
  else if (raw.includes('/embed/'))     id = raw.split('/embed/')[1].split(/[?&#]/)[0]

  return id
      ? `https://www.youtube-nocookie.com/embed/${id}?rel=0`
      : ''
})


const safeFiles = computed(() => {
  const list: any[] = []

  /* Main product image always first. A variant without its own ImageKey
     inherits the product's - the same fallback pfiles already does for Files. */
  const mainKey = currentItem.value?.ImageKey ?? product.value?.ImageKey
  if (mainKey) list.push({Key: mainKey, isMain: true})

  /* Remaining images sorted by SortOrder, skip duplicates */
  list.push(
      ...(pfiles.value || [])
          .filter(Boolean)
          .filter(f => f.Key)
          .sort((a, b) => (a.SortOrder ?? 0) - (b.SortOrder ?? 0))
          .filter(f => f.Key !== mainKey)
  )

  if (video.value) {
    
    const rawUrl = video.value.Path ?? ''

    
    let id = ''
    if (rawUrl.includes('youtu.be/')) {
      id = rawUrl.split('youtu.be/')[1].split(/[?&#]/)[0]
    } else if (rawUrl.includes('watch?v=')) {
      id = rawUrl.split('watch?v=')[1].split(/[?&#]/)[0]
    } else if (rawUrl.includes('/embed/')) {
      id = rawUrl.split('/embed/')[1].split(/[?&#]/)[0]
    }

    // Only add if we found a valid YouTube ID
    if (id) {
      list.push({
        Key: 'video',
        isVideo: true,
        Thumb: `https://img.youtube.com/vi/${id}/hqdefault.jpg`, 
        VideoId: id
      })
    }
  }
  /* Norce can return the same file Key twice, and the main image usually also
     appears in Files - both produced a repeated thumbnail and, in the viewer,
     two identical slides with the counter claiming they were different. */
  const seen = new Set<string>()
  return list.filter(f => {
    const key = String(f.Key)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
})

const altHero = computed(() => getAlt(safeFiles.value[heroIndex.value], currentItem.value?.Name ?? product.value?.Name ?? ''))



const visibleParametrics = computed(() => {
  const root = product.value?.Parametrics ?? []
  const own  = selectedVariant.value?.Parametrics ?? []
  const map = new Map<number, any>()
  ;[...root, ...own].forEach(pm => map.set(pm.Id, pm))
  return [...map.values()]
      .filter(pm => !pm.IsHidden)
      .sort((a, b) => a.GroupId - b.GroupId || a.SortOrder - b.SortOrder)
})

// ListProductRelations answers with one group per relation type, and a group's
// products are in Relations.Items - see types/Relations.ts.
const flatGroups = computed(() =>
    relations.value.map(g => ({ ...g, Products: g.Relations.Items }))
)

// The variant's files, or the product's when it has none of its own - the
// same fallback as pfiles, on an empty list as well as a missing one.
const specGridFiles = computed(() =>
  selectedVariant.value?.Files?.length ? selectedVariant.value.Files : product.value?.Files ?? [])

const specGridGroups = computed(() => {
  const vis = visibleParametrics.value
  const g: { [key: string]: any[] } = {}
  vis.forEach(pm => {
    const key = pm.GroupName || 'Misc'
    g[key] = (g[key] || []).concat(pm)
  })
  return Object.entries(g).map(([name, items]) => ({name, items}))
})

// Every PDF the product has, by its format (Type) rather than by what it is
// for. Which one is the data sheet and which the manual is the file's Id, a
// file type the client names, and the name is in ListFileTypeIds - a call this
// sample does not make. So a document is labelled by its own Description.
// Without a Key or a media host a file has no address (see fileUrl), and no
// button.
const documents = computed(() => specGridFiles.value.filter(f => f.Type === PDF_TYPE && fileUrl(f)))

function openDocument(f: FileItem) {
  window.open(fileUrl(f), '_blank', 'noopener')
}

// The price shown: the selected variant's, or while none is selected the
// cheapest buyable one with the chips that are on - a "From" price. Never the
// root's Price, which is ex VAT; next to PriceIncVat it read as a markdown.
const priceItem = computed(() =>
  (choiceOpen.value && cheapestBuyable(variants.value, selection.value.choices)) || currentItem.value)

// A product has no currency of its own: Norce prices it in the application's
// default currency, since the BFF names none - see main.js.
const currency = inject('currency') as Ref<string>

const vatAmount = computed(() => {
  if (!priceItem.value?.PriceIncVat || !priceItem.value?.Price) return null
  return Math.max(0, priceItem.value.PriceIncVat - priceItem.value.Price)
})

// The chip rows, from the same functions the selection uses, so no chip is
// shown that the selection does not know (variantSelection.ts).
const variantFacets = computed(() => facetRows(variants.value))

const variants = computed<Product[]>(() => product.value?.Variants ?? [])

// The chips leave a facet open: no variant is selected, so nothing can be added.
const choiceOpen = computed(() => isChoiceOpen(variants.value, selection.value))

// The same test the chips use, so the button never offers what they rule out.
const canAddToBasket = computed(() => isBuyable(variants.value.length ? selection.value.variant : product.value))


function setFacet(code: string, key: string) {
  selection.value = choose(variants.value, selection.value, code, key)
}

function clearChoices() {
  selection.value = clearSelection(variants.value)
}

import api from '@/services/api';
import { useRoute, useRouter } from 'vue-router'
import { useBasket } from '@/composables/useBasket'
import { useCulture } from '@/composables/useCulture'
import type { BasketItem } from '@/types'

const router = useRouter();
const route = useRoute();

// `?variant=<Id>` on the shared name: the variant the language switch kept,
// when it has no name of its own in this culture - see variantInAddress.
function variantIdInAddress(): number | undefined {
  const id = Number(route.query.variant);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

const globalCulture = inject('culture') as Ref<string>; 
const isCultureInitialized = inject('isCultureInitialized') as Ref<boolean>; 
const { addItem } = useBasket()

function handleAddToBasket() {
  if (!canAddToBasket.value || !currentItem.value) return
  // PartNo and quantity only. The price list decides the price, server side -
  // see toBasketItem() in bff/index.js.
  addItem({
    PartNo: currentItem.value.PartNo,
    Quantity: 1,
  } as BasketItem)
}

// Resolves to false only when the product page answered 404: the name in the
// address means nothing in this culture. See the language switch below.
async function fetchProductData() {
  const errors: { context: string; message: string }[] = [];
  let exists = true;
  try {
    // One call. Which Norce calls run in parallel is the BFF's business, not
    // the browser's. A failed promotions, relations or flags call does not fail
    // the page: the BFF sends an empty list and names it in `errors`.
    const page = await api.getProductPage(props.uniqueName).then(r => r.data);
    const p = page.product;
    product.value = p;
    promotions.value = page.promotions ?? [];
    relations.value = page.relations ?? [];
    flags.value = page.flags ?? [];
    errors.push(...(page.errors ?? []));

    // An address can name the whole product (its shared unique name) or one
    // variant (that variant's own unique name). Both find the same product, so
    // the variant the address named is the one in Variants with that name. Only
    // an address that names the whole product starts on the first buyable one.
    // The chips start on that variant's values.
    selection.value = startSelection(p?.Variants ?? [], props.uniqueName, variantIdInAddress());

  } catch (error: any) {
    exists = error.response?.status !== 404;
    errors.push({ context: 'Product', message: error.message });
  }

  if (errors.length > 0) {
    debugPopup?.show(errors);
  }
  return exists;
}

// The load in progress, or null before the first. A language switch waits for
// it, because the product's Id - the one thing that is the same in every
// culture - comes from it.
let pageLoad: Promise<boolean> | null = null;

function loadPage() {
  pageLoad = fetchProductData();
  return pageLoad;
}

// Data fetching is deferred until culture is initialized (see watch below)
watch(isCultureInitialized, async (isInitialized) => {
  if (isInitialized) {
    await loadPage();
  }
}, { immediate: true }); // Use immediate: true to check on mount

watch(selectedVariant, () => { heroIndex.value = 0; lightboxIndex.value = null })

// A language switch: the language selector has put the new culture in front of
// the old unique name. Unique names are per culture, so that name may mean
// nothing in the new language - see /api/uniquename in bff/index.js. Ask for
// this product's name in the new culture by its Id, and move there if it
// differs; the RouterView key in App.vue then builds the page from scratch. The
// same name in both cultures is the same page, so it only needs the new texts.
//
// The prop changes only while this page stays mounted, which is while the
// unique name stays the same: a switch in the language selector, or Back to the
// same name in another culture. Only the selector's address holds the old
// culture's name. Back and Forward restore an address made in its own culture,
// so they load it as written, ?variant= included: a lookup would read the
// product as the old culture has it, where the name can mean another variant
// or none. Back to another name builds a new page instead (the RouterView key
// in App.vue), and that page needs no lookup either.
//
// Every switch takes a number, and leaving the page takes one too. A switch
// that finds a newer number after an await has been overtaken - by another
// switch, or by a click to another product - and stops, rather than moving to
// a name in a language the shopper has already left.
let latestSwitch = 0;
onUnmounted(() => { latestSwitch++ });

const { lastNavigationFromSelector } = useCulture();

watch(() => props.culture, async () => {
  // No load yet: the first one will ask in the new culture anyway. This is
  // App.vue moving an address with a culture the application does not offer,
  // just before it lets the first load start.
  if (!pageLoad) return;
  // Read now: the router.replace below is a navigation of its own.
  const fromSelector = lastNavigationFromSelector();

  const thisSwitch = ++latestSwitch;
  // The first load may still be on its way, in the old culture. Asking for the
  // old name in the new culture instead can find nothing, so wait for the Id.
  await pageLoad;
  if (thisSwitch !== latestSwitch) return;
  if (!fromSelector || !product.value) return loadPage();

  try {
    // An address that named a variant asks for that variant's name in the new
    // culture, so the switch keeps the variant. Otherwise the product's. A
    // variant without a name there gets the product's name and its own Id
    // back, which goes in the address as ?variant=.
    const named = variantInAddress(variants.value, props.uniqueName, variantIdInAddress());
    const { uniqueName, variantId } = await (named
      ? api.getUniqueName(named.Id, { variant: true })
      : api.getUniqueName(product.value.Id)).then(r => r.data);
    if (thisSwitch !== latestSwitch) return;
    const target = {
      name: 'ProductPage', params: { uniqueName }, query: variantId ? { variant: String(variantId) } : {},
    };
    if (uniqueName !== props.uniqueName) {
      // replace, not push: Back should not lead to the old name, which this
      // culture does not know.
      await router.replace(target);
      return;
    }
    // The same name, so the same page: it stays and loads below, with the
    // ?variant= the new culture needs.
    if (target.query.variant !== route.query.variant) {
      await router.replace(target);
      if (thisSwitch !== latestSwitch) return;
    }
  } catch (error: any) {
    if (thisSwitch !== latestSwitch) return;
    debugPopup?.show([{ context: 'Product', message: error.response?.data?.error ?? error.message }]);
    // A 404 means the product has no name in this culture, and so no page in
    // it - see /api/uniquename. Any other failure says nothing about the
    // address: it may well be valid - Back to an earlier entry, or a name that
    // is the same in both cultures - so load it as it stands. If that finds
    // nothing either, the address names nothing that exists here and would
    // fail when reloaded or shared; the start page in this language is the
    // nearest address that does exist.
    const exists = error.response?.status !== 404 && await loadPage();
    if (!exists && thisSwitch === latestSwitch) {
      await router.replace({ name: 'ProductListView' });
    }
    return;
  }

  await loadPage();
});

provide('product', currentItem)
</script>

<style scoped>
@import './ProductPage.css';
</style>
