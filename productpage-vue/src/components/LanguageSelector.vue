<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useCulture } from '@/composables/useCulture';

interface Culture {
  Id: number;
  Name: string;
  Code: string;
}

const props = defineProps<{
  cultures: Culture[];
}>();

const { culture, markSelectorSwitch } = useCulture();
const router = useRouter();
const route = useRoute();

// Choosing a language is a navigation: the same page under another culture.
// The router then sets the culture from the address. A push, not a replace, so
// Back returns to the page in the language it was in. The product page moves on
// to its unique name in the new language by itself - see ProductPage.vue. The
// query goes along: a product page's ?variant= says which variant to keep. The
// mark tells the page that this address holds the old culture's name.
const selectedCultureCode = computed({
  get: () => culture.value,
  set: (val) => {
    markSelectorSwitch();
    router.push({ params: { culture: val }, query: route.query });
  },
});
</script>

<template>
  <div class="language-selector">
    <select v-model="selectedCultureCode" class="lang-select">
      <option v-for="c in cultures" :key="c.Id" :value="c.Code">
        {{ c.Name }}
      </option>
    </select>
  </div>
</template>

<style scoped>
.language-selector {
  position: relative;
  display: inline-block;
}

.lang-select {
  appearance: none;
  background-color: transparent;
  border: 1px solid #ddd;
  border-radius: 4px;
  padding: 6px 30px 6px 10px;
  font-size: 0.9rem;
  font-family: inherit;
  cursor: pointer;
  background-image: url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%23666%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.5-12.8z%22%2F%3E%3C%2Fsvg%3E");
  background-repeat: no-repeat;
  background-position: right 10px top 50%;
  background-size: 10px auto;
  color: #333;
}

.lang-select:focus {
  outline: none;
  border-color: #aaa;
}
</style>
