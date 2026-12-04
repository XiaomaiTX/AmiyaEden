<template>
  <div class="fuxi-hall-manage" v-loading="loading">
    <section class="fuxi-hall-manage__layout">
      <ElCard class="art-table-card" shadow="never">
        <template #header>
          <span>{{ t('fuxiHall.manage.pageConfig') }}</span>
        </template>

        <ElForm label-position="top">
          <ElFormItem :label="t('fuxiHall.manage.pageTitle')">
            <ElInput v-model="pageForm.title" />
          </ElFormItem>
          <ElFormItem :label="t('fuxiHall.manage.pageSubtitle')">
            <ElInput v-model="pageForm.subtitle" />
          </ElFormItem>
          <ElFormItem :label="t('fuxiHall.manage.pageDescription')">
            <ArtWangEditor v-model="pageForm.description_html" height="220px" />
          </ElFormItem>
          <fieldset class="hall-floors">
            <legend>{{ t('fuxiHall.fame.floorSettings') }}</legend
            ><p>{{ t('fuxiHall.fame.floorHint') }}</p>
            <div v-for="(floor, index) in pageForm.floors" :key="floor.key" class="hall-floor-row">
              <ElInput
                v-model="floor.name"
                :aria-label="t('fuxiHall.fame.floorName')"
                :maxlength="64"
                :placeholder="
                  ['top', 'second', 'first'].includes(floor.key)
                    ? t(`fuxiHall.fame.floors.${floor.key}`)
                    : t('fuxiHall.fame.floorName')
                "
              />
              <ElInputNumber
                v-model="floor.capacity"
                :aria-label="t('fuxiHall.fame.capacity')"
                :min="1"
                :max="10000"
              />
              <ElButton
                :aria-label="t('fuxiHall.fame.moveUp')"
                :disabled="index === 0"
                @click="moveFloor(index, -1)"
                >↑</ElButton
              >
              <ElButton
                :aria-label="t('fuxiHall.fame.moveDown')"
                :disabled="index === pageForm.floors.length - 1"
                @click="moveFloor(index, 1)"
                >↓</ElButton
              >
              <ElButton @click="pageForm.floors.splice(index, 1)">{{
                t('common.delete')
              }}</ElButton>
            </div>
            <ElButton
              :disabled="pageForm.floors.length >= 12"
              @click="
                pageForm.floors.push({
                  key: `floor-${Date.now()}`,
                  name: t('fuxiHall.fame.newFloor'),
                  capacity: 12
                })
              "
              >{{ t('fuxiHall.fame.addFloor') }}</ElButton
            >
          </fieldset>
          <ElFormItem>
            <ElButton type="primary" :loading="savingPage" @click="void savePage()">
              {{ t('common.save') }}
            </ElButton>
          </ElFormItem>
        </ElForm>
      </ElCard>

      <ElCard class="art-table-card" shadow="never">
        <template #header>
          <div class="fuxi-hall-manage__card-header">
            <span>{{ t('fuxiHall.manage.cardList') }}</span>
            <div
              ><ElButton
                :loading="refreshing"
                :disabled="refreshing"
                @click="refreshContributions"
                >{{ t('fuxiHall.contributions.refresh') }}</ElButton
              ><ElButton type="success" @click="openCreateCard">
                {{ t('fuxiHall.manage.addCard') }}
              </ElButton></div
            >
          </div>
        </template>

        <ElTable :data="cards" row-key="id">
          <ElTableColumn :label="t('fuxiHall.manage.order')" width="120">
            <template #default="{ $index }">
              <div class="fuxi-hall-manage__order-buttons">
                <ElButton size="small" text @click="void moveCard($index, -1)">↑</ElButton>
                <ElButton size="small" text @click="void moveCard($index, 1)">↓</ElButton>
              </div>
            </template>
          </ElTableColumn>
          <ElTableColumn :label="t('fuxiHall.fame.floor')" min-width="120"
            ><template #default="{ row }">{{
              pageForm.floors.find((floor) => floor.key === row.floor_key)?.name ||
              t(`fuxiHall.fame.floors.${row.floor_key}`)
            }}</template></ElTableColumn
          >
          <ElTableColumn prop="nickname" :label="t('fuxiHall.manage.nickname')" min-width="140" />
          <ElTableColumn
            prop="main_character_name"
            :label="t('fuxiHall.manage.mainCharacterName')"
            min-width="180"
          />
          <ElTableColumn :label="t('fuxiHall.manage.title')" min-width="220">
            <template #default="{ row }">
              <div class="fuxi-hall-manage__title-tags">
                <ElTag
                  v-for="tag in row.title_tags"
                  :key="`${row.id}-${tag}`"
                  size="small"
                  effect="plain"
                  round
                  :style="getTagStyle(row.accent_color)"
                >
                  {{ tag }}
                </ElTag>
              </div>
            </template>
          </ElTableColumn>
          <ElTableColumn prop="visible" :label="t('fuxiHall.manage.visible')" width="90">
            <template #default="{ row }">
              <ElTag :type="row.visible ? 'success' : 'info'">
                {{ row.visible ? t('fuxiHall.manage.visibleOn') : t('fuxiHall.manage.visibleOff') }}
              </ElTag>
            </template>
          </ElTableColumn>
          <ElTableColumn :label="t('common.operation')" width="200" fixed="right">
            <template #default="{ row }">
              <ElButton size="small" @click="openEditCard(row)">
                {{ t('common.edit') }}
              </ElButton>
              <ElButton size="small" type="danger" @click="void removeCard(row)">
                {{ t('common.delete') }}
              </ElButton>
            </template>
          </ElTableColumn>
        </ElTable>
      </ElCard>

      <ElCard class="art-table-card">
        <template #header>
          <span>{{ t('fuxiHall.manage.previewPanel') }}</span>
        </template>

        <div class="fuxi-hall-manage__preview">
          <FuxiHallBanner
            preview
            :title="previewPage.title || t('fuxiHall.manage.previewFallbackTitle')"
            :subtitle="previewPage.subtitle"
          />

          <article
            v-if="previewPage.description_html"
            class="fuxi-hall-manage__preview-intro"
            v-html="previewPage.description_html"
          />

          <section v-for="floor in pageForm.floors" :key="floor.key">
            <h4
              >{{ floor.name || t(`fuxiHall.fame.floors.${floor.key}`) }} ·
              {{ previewCards.filter((card) => card.floor_key === floor.key).length }}/{{
                floor.capacity
              }}</h4
            >
            <div
              class="fuxi-hall-manage__preview-grid"
              :style="{
                maxWidth: `${Math.max(1, previewCards.filter((card) => card.floor_key === floor.key).length) * 396 - 16}px`
              }"
            >
              <FuxiHallMemberCard
                v-for="card in previewCards.filter((item) => item.floor_key === floor.key)"
                :key="card.id"
                :card="card"
              />
            </div>
          </section>

          <section v-if="!previewCards.length" class="fuxi-hall-manage__preview-empty">
            <span>{{ t('fuxiHall.manage.previewEmpty') }}</span>
          </section>
        </div>
      </ElCard>
    </section>

    <FuxiHallCardEditor
      ref="cardEditor"
      v-model:open="cardDialogOpen"
      mode="admin"
      :page-key="currentPageKey"
      :floors="pageForm.floors"
      @saved="void reloadCards()"
    />
  </div>
</template>

<script setup lang="ts">
  import type { HallFloor, HallPage, HallPageKey } from '@/api/generated/client'
  import { computed, onActivated, onMounted, reactive, ref } from 'vue'
  import { ElMessage, ElMessageBox } from 'element-plus'
  import { useI18n } from 'vue-i18n'

  import {
    deleteHallCard,
    getHallPageConfig,
    listHallCards,
    refreshContributions as refreshHallContributions,
    reorderCards,
    updateHallPageConfig
  } from '@/api/generated/client'
  import { unwrapContract } from '@/api/response'
  import FuxiHallMemberCard from '../components/FuxiHallMemberCard.vue'
  import FuxiHallBanner from '../components/FuxiHallBanner.vue'
  import FuxiHallCardEditor from '../components/FuxiHallCardEditor.vue'

  const { t } = useI18n()

  const refreshing = ref(false)
  const loading = ref(false)
  const savingPage = ref(false)
  const currentPageKey = ref<HallPageKey>('hall-of-fame')
  const pageConfig = ref<HallPage | null>(null)
  const cards = ref<Api.FuxiHall.Card[]>([])

  const cardDialogOpen = ref(false)
  const cardEditor = ref<InstanceType<typeof FuxiHallCardEditor> | null>(null)

  type PageFormState = {
    title: string
    subtitle: string
    description_html: string
    floors: HallFloor[]
  }

  const pageForm = reactive<PageFormState>({
    title: '',
    subtitle: '',
    description_html: '',
    floors: []
  })

  const previewPage = computed(() => ({
    title: pageForm.title.trim(),
    subtitle: pageForm.subtitle.trim(),
    description_html: pageForm.description_html
  }))

  // While the editor is open its live draft replaces the edited card (or joins as a new one).
  const previewCards = computed(() => {
    const visibleCards = cards.value.filter((card) => card.visible).map((card) => ({ ...card }))
    const previewCard = cardEditor.value?.previewCard
    if (!cardDialogOpen.value || !previewCard) {
      return visibleCards
    }
    const editingCardId = previewCard.id > 0 ? previewCard.id : null

    if (!previewCard.visible) {
      return editingCardId ? visibleCards.filter((card) => card.id !== editingCardId) : visibleCards
    }

    if (!editingCardId) {
      return [...visibleCards, previewCard]
    }

    const nextCards = visibleCards.filter((card) => card.id !== editingCardId)
    const existingIndex = cards.value.findIndex((card) => card.id === editingCardId)
    if (existingIndex < 0) {
      return [...nextCards, previewCard]
    }

    const insertIndex = Math.min(existingIndex, nextCards.length)
    nextCards.splice(insertIndex, 0, previewCard)
    return nextCards
  })

  onMounted(() => {
    void loadPage()
  })
  // Returning from the cached hall-of-fame tab picks up card edits made there. Only cards are
  // refreshed so unsaved page-form edits survive; a failed background refresh keeps the current list.
  onActivated(() => {
    if (pageConfig.value) loadCards().catch(() => undefined)
  })

  async function loadPage() {
    loading.value = true
    try {
      const [nextPage, nextCards] = await Promise.all([
        unwrapContract(getHallPageConfig(currentPageKey.value, { showErrorMessage: false })),
        unwrapContract(listHallCards(currentPageKey.value, { showErrorMessage: false }))
      ])
      pageConfig.value = nextPage
      cards.value = nextCards
      pageForm.floors = nextPage.floors.map((floor) => ({ ...floor }))
      pageForm.title = nextPage.title
      pageForm.subtitle = nextPage.subtitle
      pageForm.description_html = nextPage.description_html
    } catch (error) {
      ElMessage.error(
        error instanceof Error
          ? error.message.startsWith('fuxiHall.')
            ? t(error.message)
            : error.message
          : t('fuxiHall.manage.loadFailed')
      )
    } finally {
      loading.value = false
    }
  }

  async function savePage() {
    if (!pageForm.title?.trim()) {
      ElMessage.warning(t('fuxiHall.manage.titleRequired'))
      return
    }

    savingPage.value = true
    try {
      const saved = await unwrapContract(
        updateHallPageConfig(
          currentPageKey.value,
          {
            title: pageForm.title.trim(),
            subtitle: pageForm.subtitle?.trim() || '',
            floors: pageForm.floors,
            description_html: pageForm.description_html || ''
          },
          { showErrorMessage: false }
        )
      )
      pageConfig.value = saved
      ElMessage.success(t('fuxiHall.manage.saveSuccess'))
    } catch (error) {
      ElMessage.error(
        error instanceof Error
          ? error.message.startsWith('fuxiHall.')
            ? t(error.message)
            : error.message
          : t('fuxiHall.manage.saveFailed')
      )
    } finally {
      savingPage.value = false
    }
  }

  function openCreateCard() {
    cardEditor.value?.openCreate(pageForm.floors.at(-1)?.key ?? 'first')
  }

  function openEditCard(card: Api.FuxiHall.Card) {
    cardEditor.value?.openEdit(card)
  }

  async function reloadCards() {
    try {
      await loadCards()
    } catch (error) {
      ElMessage.error(
        error instanceof Error
          ? error.message.startsWith('fuxiHall.')
            ? t(error.message)
            : error.message
          : t('fuxiHall.manage.loadFailed')
      )
    }
  }

  async function refreshContributions() {
    refreshing.value = true
    try {
      await unwrapContract(refreshHallContributions({ showErrorMessage: false }))
      await loadCards()
      ElMessage.success(t('fuxiHall.contributions.refreshed'))
    } catch (error) {
      ElMessage.error(
        error instanceof Error
          ? error.message.startsWith('fuxiHall.')
            ? t(error.message)
            : error.message
          : t('fuxiHall.errors.refresh')
      )
    } finally {
      refreshing.value = false
    }
  }
  async function loadCards() {
    cards.value = await unwrapContract(
      listHallCards(currentPageKey.value, { showErrorMessage: false })
    )
  }

  async function removeCard(card: Api.FuxiHall.Card) {
    try {
      await ElMessageBox.confirm(t('fuxiHall.manage.deleteConfirm'), t('common.tips'), {
        type: 'warning',
        confirmButtonText: t('common.confirm'),
        cancelButtonText: t('common.cancel')
      })
    } catch {
      return
    }

    try {
      await unwrapContract(deleteHallCard(card.id, { showErrorMessage: false }))
      await loadCards()
      ElMessage.success(t('fuxiHall.manage.deleteSuccess'))
    } catch (error) {
      ElMessage.error(
        error instanceof Error
          ? error.message.startsWith('fuxiHall.')
            ? t(error.message)
            : error.message
          : t('fuxiHall.manage.saveFailed')
      )
    }
  }

  async function moveCard(index: number, delta: number) {
    const nextIndex = index + delta
    if (nextIndex < 0 || nextIndex >= cards.value.length) {
      return
    }

    const previous = cards.value.map((card) => ({ ...card }))
    const reordered = cards.value.map((card) => ({ ...card }))
    const current = reordered[index]
    reordered[index] = reordered[nextIndex]
    reordered[nextIndex] = current
    reordered.forEach((card, idx) => {
      card.sort_order = idx + 1
    })
    cards.value = reordered

    try {
      await unwrapContract(
        reorderCards(
          {
            page_key: currentPageKey.value,
            ordered_ids: reordered.map((card) => card.id)
          },
          { showErrorMessage: false }
        )
      )
    } catch (error) {
      cards.value = previous
      ElMessage.error(
        error instanceof Error
          ? error.message.startsWith('fuxiHall.')
            ? t(error.message)
            : error.message
          : t('fuxiHall.manage.sortFailed')
      )
    }
  }

  function moveFloor(index: number, delta: number) {
    const floors = pageForm.floors
    ;[floors[index], floors[index + delta]] = [floors[index + delta], floors[index]]
  }

  function getTagStyle(accentColor: string) {
    return {
      color: accentColor,
      borderColor: accentColor,
      backgroundColor: 'transparent'
    }
  }
</script>

<style scoped>
  .hall-floors {
    margin-bottom: 20px;
  }
  .hall-floor-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 12px 0;
  }
  .hall-floor-row .el-input {
    flex: 1;
    min-width: 120px;
  }
  .fuxi-hall-manage {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-height: 0;
    padding: 20px;
  }

  .fuxi-hall-manage__toolbar-inner {
    display: flex;
    align-items: flex-end;
    gap: 12px;
    flex-wrap: wrap;
  }

  .fuxi-hall-manage__toolbar-inner :deep(.el-tabs__header) {
    margin: 0;
  }

  .fuxi-hall-manage__card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .fuxi-hall-manage__layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
    min-height: 0;
  }

  .fuxi-hall-manage__order-buttons {
    display: flex;
    gap: 4px;
  }

  .fuxi-hall-manage__title-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .fuxi-hall-manage__stats {
    display: flex;
    flex-direction: column;
    gap: 2px;
    color: var(--el-text-color-regular);
    font-size: 13px;
    line-height: 1.4;
  }

  .fuxi-hall-manage__preview {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .fuxi-hall-manage__preview-intro {
    border-radius: 12px;
    background: var(--el-fill-color-light);
    color: var(--el-text-color-regular);
    line-height: 1.65;
    padding: 12px;
  }

  .fuxi-hall-manage__preview-grid {
    display: grid;
    width: 100%;
    margin-inline: auto;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
    gap: 16px;
  }

  .fuxi-hall-manage__preview-empty {
    border-radius: 12px;
    background: var(--el-fill-color-light);
    color: var(--el-text-color-secondary);
    padding: 16px;
    text-align: center;
  }

  @media (max-width: 768px) {
    .fuxi-hall-manage {
      padding: 14px;
    }
  }
</style>
