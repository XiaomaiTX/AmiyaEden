<template>
  <div class="fx-gallery" v-loading="loading">
    <FuxiHallBanner
      :title="page?.title || t('fuxiHall.manage.previewFallbackTitle')"
      :subtitle="page?.subtitle"
    >
      <nav
        v-if="page && page.floors.length > 1"
        class="fx-index"
        :aria-label="t('fuxiHall.fame.floorIndex')"
      >
        <span>{{ t('fuxiHall.fame.floorIndex') }}</span>
        <button
          v-for="floor in page.floors"
          :key="floor.key"
          type="button"
          :aria-controls="`fx-floor-${floor.key}`"
          @click="showFloor(floor.key)"
        >
          {{ floor.name || t(`fuxiHall.fame.floors.${floor.key}`) }}
        </button>
      </nav>
    </FuxiHallBanner>
    <div v-if="error" role="alert" class="hall-error">
      {{ error }} <ElButton @click="loadPage()">{{ t('fuxiHall.fame.retry') }}</ElButton>
    </div>
    <article v-if="page?.description_html" class="fx-intro" v-html="page.description_html" />
    <section
      v-for="floor in page?.floors ?? []"
      :key="floor.key"
      :id="`fx-floor-${floor.key}`"
      tabindex="-1"
      class="fx-floor"
      :aria-label="floor.name || t(`fuxiHall.fame.floors.${floor.key}`)"
    >
      <div class="fx-floor__heading">
        <h2>{{ floor.name || t(`fuxiHall.fame.floors.${floor.key}`) }}</h2>
        <span>{{ t('fuxiHall.fame.memberCount', { count: floorCards(floor.key).length }) }}</span>
      </div>
      <div
        class="fx-grid"
        :style="{ maxWidth: `${Math.max(1, floorCards(floor.key).length) * 396 - 16}px` }"
      >
        <FuxiHallMemberCard v-for="card in floorCards(floor.key)" :key="card.id" :card="card">
          <template v-if="canManage || card.can_edit" #action>
            <ElButton
              v-if="canManage"
              size="small"
              :loading="opening === card.id"
              :disabled="opening !== null"
              @click="void openEditor('admin', card)"
              >{{ t('common.edit') }}</ElButton
            >
            <ElButton
              v-else
              size="small"
              :loading="opening === card.id"
              :disabled="opening !== null"
              @click="void openEditor('self', card)"
              >{{ t('fuxiHall.fame.editMine') }}</ElButton
            >
          </template>
        </FuxiHallMemberCard>
      </div>
    </section>
    <p v-if="!loading && !error && cards.length === 0" class="hall-empty">{{
      t('fuxiHall.public.emptyTitle')
    }}</p>
    <FuxiHallCardEditor
      ref="cardEditor"
      v-model:open="editorOpen"
      :mode="editorMode"
      page-key="hall-of-fame"
      :floors="page?.floors ?? []"
      @saved="void loadPage(true)"
    />
  </div>
</template>
<script setup lang="ts">
  import type { HallPage } from '@/api/generated/client'
  import { onActivated, onMounted, ref } from 'vue'
  import { ElMessage } from 'element-plus'
  import { useI18n } from 'vue-i18n'
  import { getHall, listHallCards } from '@/api/generated/client'
  import { unwrapContract } from '@/api/response'
  import FuxiHallMemberCard from '../components/FuxiHallMemberCard.vue'
  import FuxiHallBanner from '../components/FuxiHallBanner.vue'
  import FuxiHallCardEditor from '../components/FuxiHallCardEditor.vue'
  // Admin routes are enforced server-side; this flag only decides which editor to offer.
  defineProps<{ canManage: boolean }>()
  const { t } = useI18n()
  function showFloor(key: string) {
    const section = document.getElementById(`fx-floor-${key}`)
    // The Vue header overlays both the desktop scroll pane and mobile document.
    const headerHeight = document.getElementById('app-header')?.getBoundingClientRect().height ?? 0
    section?.style.setProperty('--fx-sticky-header-height', `${headerHeight}px`)
    section?.focus({ preventScroll: true })
    section?.scrollIntoView({ block: 'start' })
  }
  const page = ref<HallPage | null>(null)
  const cards = ref<Api.FuxiHall.Card[]>([])
  const loading = ref(false)
  const error = ref('')
  const editorOpen = ref(false)
  const editorMode = ref<'admin' | 'self'>('self')
  const cardEditor = ref<InstanceType<typeof FuxiHallCardEditor> | null>(null)
  const opening = ref<number | null>(null)
  function message(caught: unknown) {
    const value = caught instanceof Error ? caught.message : 'fuxiHall.errors.load'
    return value.startsWith('fuxiHall.') ? t(value) : value
  }
  function floorCards(key: string) {
    return cards.value.filter((card) => card.floor_key === key)
  }
  // quiet refreshes keep the current cards on screen instead of showing the loading mask.
  async function loadPage(quiet = false) {
    loading.value = !quiet
    error.value = ''
    try {
      const result = await unwrapContract(getHall({ showErrorMessage: false }))
      page.value = result.page
      cards.value = result.cards
    } catch (caught) {
      error.value = message(caught)
    } finally {
      loading.value = false
    }
  }
  // Both editors start from a fresh copy of the card. The self editor rewrites every presentation
  // field, so a copy loaded long ago would undo an admin's later title or colour change. The
  // public payload omits contribution offsets, so the admin editor loads the management copy;
  // saving the public copy would reset its offsets to zero.
  async function openEditor(mode: 'admin' | 'self', card: Api.FuxiHall.Card) {
    opening.value = card.id
    try {
      let fresh: Api.FuxiHall.Card | undefined
      if (mode === 'admin') {
        const manageCards = await unwrapContract(
          listHallCards('hall-of-fame', { showErrorMessage: false })
        )
        fresh = manageCards.find((item) => item.id === card.id)
      } else {
        const result = await unwrapContract(getHall({ showErrorMessage: false }))
        page.value = result.page
        cards.value = result.cards
        fresh = result.cards.find((item) => item.id === card.id)
        if (fresh && !fresh.can_edit) throw new Error('fuxiHall.errors.denied')
      }
      if (!fresh) throw new Error('fuxiHall.errors.cardNotFound')
      editorMode.value = mode
      cardEditor.value?.openEdit(fresh)
    } catch (caught) {
      ElMessage.error(message(caught))
    } finally {
      opening.value = null
    }
  }
  onMounted(() => void loadPage())
  // Returning from the cached manage tab picks up card edits made there.
  onActivated(() => {
    if (page.value) void loadPage(true)
  })
</script>
<style scoped>
  .hall-error {
    color: var(--el-color-danger);
  }
  .hall-empty {
    text-align: center;
    color: var(--el-text-color-secondary);
    padding: 48px 0;
  }
</style>
