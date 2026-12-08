<template>
  <teleport to="body">
    <div v-if="isDrawerOpen" class="cart-drawer">
      <button class="cart-backdrop" @click="closeDrawer" aria-label="Close cart drawer"></button>
      <aside ref="panel" class="cart-panel" role="dialog" aria-modal="true" :aria-label="$t('cart.title')">
        <header class="cart-header">
          <h2>{{ $t('cart.title') }}</h2>
          <button class="cart-close" @click="closeDrawer" aria-label="Close cart drawer">&times;</button>
        </header>

        <!-- The rows the shopper chose. Fee rows (freight etc.) are shown
             read-only below; a package's contents under the package. -->
        <section v-if="productItems.length" class="cart-items">
          <article v-for="item in productItems" :key="item.LineNo ?? item.Id" class="cart-item">
            <div class="cart-item-main">
              <div class="cart-item-title">{{ decodeEntities(item.Name) || item.PartNo }}</div>
              <div class="cart-item-meta">{{ item.PartNo }}</div>
            </div>
            <!-- Removing the package removes these with it: Norce deletes the
                 rows whose ParentLineNo is the deleted line. -->
            <ul v-if="childrenOf(basket?.Items ?? [], item).length" class="cart-item-children">
              <li v-for="child in childrenOf(basket?.Items ?? [], item)" :key="child.LineNo ?? child.Id">
                {{ child.Quantity }} &times; {{ decodeEntities(child.Name) || child.PartNo }}
              </li>
            </ul>
            <div class="cart-item-controls">
              <!-- Controls only where Norce says the row can be changed. -->
              <input
                v-if="canChange(item)"
                class="cart-qty"
                type="number"
                min="1"
                max="9999"
                :value="item.Quantity"
                :disabled="isLoading"
                @change="onQuantityChange(item, $event)"
              />
              <span v-else class="cart-qty-fixed">{{ item.Quantity }}</span>
              <!-- Inc VAT, like the product list and product page. The ex VAT
                   amount is only shown as a subtotal below. -->
              <div class="cart-item-price">
                {{ formatCurrency(resolveUnitPrice(item, true)) }}
              </div>
              <button v-if="canChange(item)" class="cart-remove" :disabled="isLoading" @click="removeItem(item)">
                {{ $t('cart.remove') }}
              </button>
              <span v-else></span>
            </div>
          </article>
        </section>

        <section v-else class="cart-empty">
          <p>{{ $t('cart.empty') }}</p>
        </section>

        <footer class="cart-footer">
          <div class="cart-summary">
            <div v-for="fee in feeItems" :key="fee.LineNo ?? fee.Id" class="cart-summary-row">
              <span>{{ fee.Name }}</span>
              <strong>{{ formatCurrency(resolveUnitPrice(fee, true) *(fee.Quantity ?? 1)) }}</strong>
            </div>
            <div class="cart-summary-row">
              <span>{{ $t('cart.subtotal') }}</span>
              <strong>{{ formatCurrency(subtotal) }}</strong>
            </div>
            <div class="cart-summary-row">
              <span>{{ $t('cart.subtotalIncVat') }}</span>
              <strong>{{ formatCurrency(subtotalIncVat) }}</strong>
            </div>
          </div>
          <button class="btn btn-outline cart-clear" :disabled="isLoading" @click="startNewBasket">
            {{ $t('cart.clear') }}
          </button>
          <!-- No checkout link on this branch. The Storefront course ends at the
               basket; the checkout branch adds the /checkout route and puts the
               button back here. -->
        </footer>
      </aside>
    </div>
  </teleport>
</template>

<script setup lang="ts">
import { ref, watch, nextTick, onUnmounted, inject, type Ref } from 'vue'
import { useBasket } from '@/composables/useBasket'
import { useCulture } from '@/composables/useCulture'
import { formatMoney, decodeEntities } from '@/composables/useHelpers'
import { canChange, childrenOf } from '@/lib/basketRows'
import type { BasketItem } from '@/types'

const {
  basket,
  productItems,
  feeItems,
  isDrawerOpen,
  isLoading,
  closeDrawer,
  removeItem,
  updateItemQuantity,
  subtotal,
  subtotalIncVat,
  resolveUnitPrice,
  startNewBasket,
} = useBasket()
const { culture } = useCulture()
// The basket says its own currency; the application's is for before it has one.
const currency = inject('currency') as Ref<string>

function onQuantityChange(item: BasketItem, event: Event) {
  const target = event.target as HTMLInputElement
  const nextQuantity = Number.parseInt(target.value, 10)
  if (Number.isNaN(nextQuantity)) return
  updateItemQuantity(item, nextQuantity)
}

function formatCurrency(value: number) {
  return formatMoney(value, basket.value?.CurrencyCode || currency.value, culture.value)
}

/*
 * The panel says role="dialog" aria-modal="true", which is a promise to the
 * screen reader that the rest of the page is out of reach. It was not: focus
 * stayed where it was, Tab walked straight through the obscured page behind the
 * drawer, and Escape did nothing. Either behave like a modal or stop claiming to
 * be one.
 */
const panel = ref<HTMLElement | null>(null)
let previouslyFocused: HTMLElement | null = null

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'

function focusable(): HTMLElement[] {
  if (!panel.value) return []
  return Array.from(panel.value.querySelectorAll<HTMLElement>(FOCUSABLE))
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    closeDrawer()
    return
  }

  if (event.key !== 'Tab') return

  const items = focusable()
  if (!items.length) return

  const first = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement as HTMLElement | null

  // Wrap at both ends, and pull focus back in if it has escaped the panel.
  if (event.shiftKey && (active === first || !panel.value?.contains(active))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (active === last || !panel.value?.contains(active))) {
    event.preventDefault()
    first.focus()
  }
}

watch(isDrawerOpen, async (open) => {
  if (open) {
    previouslyFocused = document.activeElement as HTMLElement | null
    document.addEventListener('keydown', onKeydown)
    await nextTick()
    focusable()[0]?.focus()
  } else {
    document.removeEventListener('keydown', onKeydown)
    // Back to the button that opened it, so keyboard users do not restart at the
    // top of the document every time they close the cart.
    previouslyFocused?.focus()
    previouslyFocused = null
  }
})

onUnmounted(() => document.removeEventListener('keydown', onKeydown))
</script>
