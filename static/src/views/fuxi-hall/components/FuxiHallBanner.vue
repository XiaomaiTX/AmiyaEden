<template>
  <header class="fx-banner" :class="{ 'fx-banner--preview': preview }">
    <div class="fx-banner__scene">
      <component :is="preview ? 'h3' : 'h1'" class="fx-banner__title">{{ title }}</component>
      <p v-if="subtitle" class="fx-banner__subtitle">{{ subtitle }}</p>
    </div>
    <slot />
  </header>
</template>
<script setup lang="ts">
  import '@/assets/hall/hall.css'

  defineProps<{ title: string; subtitle?: string; preview?: boolean }>()
</script>
