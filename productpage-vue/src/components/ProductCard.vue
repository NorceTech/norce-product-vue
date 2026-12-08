<template>
  <!--
    A card without an href is a product we cannot route to - see the comment on
    the href prop. router-link throws during setup() when a required route param
    is missing, which unmounts the whole grid, so the link itself has to go.
  -->
  <component
      :is="href ? 'router-link' : 'div'"
      v-bind="href ? { to: href } : {}"
      class="product-card"
      :class="[`variant-${variant}`, { 'is-unlinked': !href }]"
  >
    <div class="image-container">
      <img
          v-if="imageKey"
          :src="cdnImg(imageKey, imageOptions)"
          :alt="displayName"
      />
      <div v-else class="placeholder" />
    </div>

    <h3 class="product-name">
      {{ displayName }}
    </h3>

    <p class="product-price">
      {{ formattedPrice }}
    </p>
  </component>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { cdnImg, decodeEntities, formatMoney } from '@/composables/useHelpers';

const props = defineProps({
  id: { type: [String, Number], required: true },
  name: { type: String, required: true },
  imageKey: { type: String, default: '' },
  // Inc VAT, as every price the storefront shows.
  price: { type: Number, required: true },
  // No defaults: a hard-coded currency or locale puts kronor on every market.
  // The currency is the application's (see main.js), the locale the page's.
  currency: { type: String, required: true },
  locale: { type: String, required: true },
  // Left undefined when the product has no UniqueName. That is the root-level SEO
  // identifier and the only param the ProductPage route takes, so without it
  // there is no product page to link to. Do not substitute VariantUniqueName:
  // it resolves to the same product but is a second URL for it, and it hides a
  // PIM data error (the variant cluster has no name in that culture, and the
  // unique URL is generated from that name).
  href: { type: [String, Object], default: undefined },
  // "list" | "relation"
  variant: { type: String, default: 'list' }
});

// Names can come from Norce with HTML entities in them; see decodeEntities.
const displayName = computed(() => decodeEntities(props.name));

// Whole units on a card; the product page shows the exact price.
const formattedPrice = computed(() => formatMoney(props.price, props.currency, props.locale, 0));

const imageOptions = computed(() => {
  // Size for the CDN. The list card's image is as wide as the card - up to
  // about 350px on a phone - so it is asked for by width, with room for a
  // high-density screen.
  return props.variant === 'relation' ? '?h=140' : '?w=600';
});
</script>

<style scoped>
.product-card {
  display: flex;
  flex-direction: column;
  text-decoration: none;
  color: inherit;

  background: #fff;
  border: 1px solid #e4e4e4;
  border-radius: 8px;
  padding: 12px;
  box-sizing: border-box;

  height: auto;               /* let the card grow with its content */
  min-height: 320px;          /* stable height */
  max-height: none;           /* no hard maximum */

  transition: border-color .15s, box-shadow .15s;
}

/* Only a card that links somewhere reacts to the pointer. */
a.product-card:hover {
  border-color: var(--primary);
  box-shadow: 0 4px 14px rgba(0, 0, 0, .08);
}

/* A product we could not build a link for: shown, but visibly not clickable. */
.product-card.is-unlinked {
  cursor: default;
  border-style: dashed;
  color: #777;
}

/* variant-specific height. The list card has none: its image area is the
   square below at the card's full width, so the image grows with the card.
   A fixed 180px height kept it a small square in the middle of a wide card
   on a phone. */
.variant-relation .image-container {
  height: 140px;
}

.image-container {
  width: 100%;
  aspect-ratio: 1 / 1;
  overflow: hidden;
  background-color: #fff;
}

.image-container img {
  width: 100%;
  height: 100%;
  object-fit: contain; /* or cover, depending on preference */
}


/* On a phone the image runs to the card's edges; on a wider screen it keeps
   the card's 12px padding. The negative margin undoes that padding, and the
   top corners follow the card's radius. */
@media (max-width: 600px) {
  .variant-list .image-container {
    width: calc(100% + 24px);
    margin: -12px -12px 0;
    border-radius: 8px 8px 0 0;
  }
}

/* Placeholder for a missing image */
.placeholder {
  width: 100%;
  height: 100%;
  /* Norce Ljusgrå behind a picture symbol at 45% of the height, so the empty
     area reads as a missing image rather than as white space. */
  background-color: #EFF3FA;
  background-image: url('@/assets/product-placeholder.svg');
  background-size: auto 45%;
  background-repeat: no-repeat;
  background-position: center;
}

.product-name {
  margin-top: 0.75rem;
  font-size: 1rem;
  line-height: 1.25;
  font-weight: 600;
  min-height: 2.5em;    /* two lines of text -> stable height */
  /* A longer name stops at two lines instead of pushing the price down. */
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}


.product-price {
  margin-top: auto;     /* tryck ner priset till botten */
  padding-top: 0.5rem;  /* keep visual distance from the text */
  font-weight: 700;
  font-size: 1.1rem;
  text-align: right;
}

/* Small adjustments for relation cards */
.variant-relation .product-name {
  font-size: 0.9rem;
}

.variant-relation .product-price {
  font-size: 1rem;
}

</style>