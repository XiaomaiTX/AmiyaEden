<template>
  <ElDialog
    v-model="open"
    :title="dialogTitle"
    :width="admin ? 'min(1180px, 94vw)' : 'min(720px, 94vw)'"
    top="4vh"
    class="fuxi-hall-card-dialog"
    :close-on-click-modal="false"
    :before-close="requestClose"
    destroy-on-close
    @opened="snapshot"
  >
    <ElForm label-position="top" @submit.prevent>
      <div class="fx-editor__grid">
        <template v-if="admin">
          <ElFormItem :label="t('fuxiHall.fame.floor')"
            ><ElSelect v-model="form.floor_key"
              ><ElOption
                v-for="floor in floors"
                :key="floor.key"
                :value="floor.key"
                :label="floor.name || t(`fuxiHall.fame.floors.${floor.key}`)" /></ElSelect
          ></ElFormItem>
          <ElFormItem :label="t('fuxiHall.fame.current')"
            ><ElSwitch v-model="form.is_current_management"
          /></ElFormItem>
        </template>
        <ElFormItem :label="t('fuxiHall.manage.nickname')" required>
          <ElInput v-model="form.nickname" :maxlength="256" />
        </ElFormItem>
        <ElFormItem v-if="admin" :label="t('fuxiHall.manage.mainCharacterName')" required>
          <ElInput v-model="form.main_character_name" />
        </ElFormItem>
        <ElFormItem :label="t('fuxiHall.manage.title')" :required="form.is_current_management">
          <div class="fx-editor__tag-input">
            <ElInput
              v-model="titleTagInput"
              :maxlength="32"
              :placeholder="t('fuxiHall.manage.titleTagPlaceholder')"
              @keydown.enter.prevent="addTitleTag"
            />
            <ElButton type="primary" plain @click="addTitleTag">
              {{ t('fuxiHall.manage.addTitleTag') }}
            </ElButton>
          </div>
          <div class="fx-editor__tags">
            <ElTag
              v-for="tag in form.title_tags"
              :key="`form-${tag}`"
              size="small"
              effect="plain"
              closable
              round
              :style="{
                color: form.accent_color,
                borderColor: form.accent_color,
                backgroundColor: 'transparent'
              }"
              @close="removeTitleTag(tag)"
            >
              {{ tag }}
            </ElTag>
          </div>
        </ElFormItem>
        <ElFormItem :label="t('fuxiHall.manage.avatarShape')">
          <ElSelect v-model="form.avatar_shape">
            <ElOption
              v-for="option in avatarShapeOptions"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            />
          </ElSelect>
        </ElFormItem>
        <ElFormItem :label="t('fuxiHall.manage.accentColor')">
          <ElColorPicker v-model="form.accent_color" :show-alpha="false" />
        </ElFormItem>
        <ElFormItem :label="t('fuxiHall.manage.fontScale')">
          <ElInputNumber
            v-model="form.font_scale"
            :min="FONT_SCALE_MIN"
            :max="FONT_SCALE_MAX"
            :precision="0"
          />
        </ElFormItem>
        <template v-if="admin">
          <ElFormItem :label="t('fuxiHall.manage.visible')">
            <ElSwitch v-model="form.visible" />
          </ElFormItem>
          <fieldset class="fx-editor__offsets">
            <legend>{{ t('fuxiHall.contributions.offsets') }}</legend>
            <p>{{ t('fuxiHall.contributions.offsetHint') }}</p>
            <div
              ><ElFormItem
                v-for="key in contributionKeys"
                :key="key"
                :label="t(`fuxiHall.contributions.${key}`)"
                ><ElInputNumber
                  v-model="form.contribution_offsets[key]"
                  :min="0"
                  :max="1000000000"
                  :precision="0" /></ElFormItem
            ></div>
          </fieldset>
        </template>
      </div>

      <ElFormItem :label="t('fuxiHall.manage.cardDescription')">
        <ArtWangEditor v-model="form.description_html" height="220px" />
      </ElFormItem>
    </ElForm>

    <template #footer>
      <ElButton :disabled="saving" @click="void requestClose()">{{ t('common.cancel') }}</ElButton>
      <ElButton type="primary" :loading="saving" @click="void submit()">
        {{ t('common.save') }}
      </ElButton>
    </template>
  </ElDialog>
</template>

<script setup lang="ts">
  import type {
    HallAvatarShape,
    HallCardCreate,
    HallFloor,
    HallPageKey
  } from '@/api/generated/client'
  import { computed, reactive, ref } from 'vue'
  import { ElMessage, ElMessageBox } from 'element-plus'
  import { useI18n } from 'vue-i18n'
  import { createCard, updateHallCard, updateHallOwnCard } from '@/api/generated/client'
  import { unwrapContract } from '@/api/response'

  // admin edits every field through the management API; self edits only the owner's
  // presentation fields through the profile API, which re-checks ownership server-side.
  const props = defineProps<{
    mode: 'admin' | 'self'
    pageKey: HallPageKey
    floors: Pick<HallFloor, 'key' | 'name'>[]
  }>()
  const emit = defineEmits<{ saved: [] }>()
  const open = defineModel<boolean>('open', { required: true })
  const { t } = useI18n()

  const contributionKeys = ['fleets', 'welfare', 'srp', 'recruitment', 'mentoring'] as const
  const FONT_SCALE_MIN = 12
  const FONT_SCALE_MAX = 20
  const TITLE_TAG_MAX = 12
  const admin = computed(() => props.mode === 'admin')
  const saving = ref(false)
  const source = ref<Api.FuxiHall.Card | null>(null)
  const titleTagInput = ref('')

  type CardFormState = {
    nickname: string
    main_character_name: string
    title_tags: string[]
    description_html: string
    accent_color: string
    avatar_shape: HallAvatarShape
    font_scale: number
    visible: boolean
    floor_key: string
    is_current_management: boolean
    contribution_offsets: Api.FuxiHall.Contributions
  }
  const emptyOffsets = () => ({ fleets: 0, welfare: 0, srp: 0, recruitment: 0, mentoring: 0 })
  const form = reactive<CardFormState>({
    nickname: '',
    main_character_name: '',
    title_tags: [],
    description_html: '',
    accent_color: '#3b82f6',
    avatar_shape: 'circle',
    font_scale: 14,
    visible: true,
    floor_key: 'first',
    is_current_management: true,
    contribution_offsets: emptyOffsets()
  })

  const dialogTitle = computed(() =>
    t(
      !admin.value
        ? 'fuxiHall.fame.editMine'
        : source.value
          ? 'fuxiHall.manage.editCard'
          : 'fuxiHall.manage.addCard'
    )
  )
  const avatarShapeOptions = computed(() =>
    ['circle', 'rounded', 'square'].map((value) => ({
      value,
      label: t(`fuxiHall.manage.avatarShape${value.charAt(0).toUpperCase() + value.slice(1)}`)
    }))
  )

  function openCreate(floorKey: string) {
    source.value = null
    Object.assign(form, {
      nickname: '',
      main_character_name: '',
      title_tags: [],
      description_html: '',
      accent_color: '#3b82f6',
      avatar_shape: 'circle',
      font_scale: 14,
      visible: true,
      floor_key: floorKey,
      is_current_management: true,
      contribution_offsets: emptyOffsets()
    })
    titleTagInput.value = ''
    open.value = true
  }

  function openEdit(card: Api.FuxiHall.Card) {
    source.value = card
    Object.assign(form, {
      nickname: card.nickname,
      main_character_name: card.main_character_name,
      title_tags: [...card.title_tags],
      description_html: card.description_html,
      accent_color: card.accent_color,
      avatar_shape: card.avatar_shape,
      font_scale: card.font_scale,
      visible: card.visible,
      floor_key: card.floor_key,
      is_current_management: card.is_current_management,
      contribution_offsets: { ...emptyOffsets(), ...card.contribution_offsets }
    })
    titleTagInput.value = ''
    open.value = true
  }

  // Live draft for the management preview; contributions keep the system snapshot and swap in
  // the draft offsets so admins can check back-filled totals before saving.
  const previewCard = computed<Api.FuxiHall.Card>(() => {
    const existing = source.value
    const contributions = contributionKeys.reduce<Api.FuxiHall.Contributions>(
      (totals, key) => {
        totals[key] =
          Math.max(
            0,
            (existing?.contributions?.[key] ?? 0) - (existing?.contribution_offsets?.[key] ?? 0)
          ) + form.contribution_offsets[key]
        return totals
      },
      { corp_pap: existing?.contributions?.corp_pap ?? 0, ...emptyOffsets() }
    )
    return {
      ...existing,
      id: existing?.id ?? -1,
      page_key: props.pageKey,
      nickname: form.nickname.trim(),
      main_character_id: 0,
      main_character_name: form.main_character_name.trim(),
      title_tags: [...form.title_tags],
      description_html: form.description_html,
      accent_color: form.accent_color,
      avatar_shape: form.avatar_shape,
      font_scale: form.font_scale,
      floor_key: form.floor_key,
      is_current_management: form.is_current_management,
      visible: form.visible,
      contribution_offsets: { ...form.contribution_offsets },
      qq: existing?.qq ?? '',
      contributions,
      contributions_updated_at: existing?.contributions_updated_at,
      sort_order: 0,
      created_at: '',
      updated_at: ''
    } as Api.FuxiHall.Card
  })

  function errorMessage(error: unknown) {
    if (!(error instanceof Error)) return t('fuxiHall.manage.saveFailed')
    return error.message.startsWith('fuxiHall.') ? t(error.message) : error.message
  }

  async function save() {
    if (!admin.value) {
      if (!source.value) return
      await unwrapContract(
        updateHallOwnCard(
          source.value.id,
          {
            nickname: form.nickname,
            description_html: form.description_html || '',
            title_tags: [...form.title_tags],
            accent_color: form.accent_color,
            avatar_shape: form.avatar_shape,
            font_scale: form.font_scale
          },
          { showErrorMessage: false }
        )
      )
      return
    }
    const payload: HallCardCreate = {
      page_key: props.pageKey,
      nickname: form.nickname.trim(),
      main_character_name: form.main_character_name.trim(),
      title_tags: [...form.title_tags],
      description_html: form.description_html || '',
      accent_color: form.accent_color,
      avatar_shape: form.avatar_shape,
      font_scale: form.font_scale,
      floor_key: form.floor_key,
      is_current_management: form.is_current_management,
      contribution_offsets: { ...form.contribution_offsets },
      visible: form.visible
    }
    await unwrapContract(
      source.value
        ? updateHallCard(source.value.id, payload, { showErrorMessage: false })
        : createCard(payload, { showErrorMessage: false })
    )
  }

  async function submit() {
    if (
      !form.nickname.trim() ||
      (admin.value && !form.main_character_name.trim()) ||
      (form.is_current_management && form.title_tags.length === 0)
    ) {
      ElMessage.warning(
        t(admin.value ? 'fuxiHall.manage.requiredFields' : 'fuxiHall.manage.ownRequiredFields')
      )
      return
    }
    // ElInputNumber yields null when cleared; the server would reject or ignore it.
    const fontScale = form.font_scale as number | null
    if (
      fontScale === null ||
      !Number.isInteger(fontScale) ||
      fontScale < FONT_SCALE_MIN ||
      fontScale > FONT_SCALE_MAX
    ) {
      ElMessage.warning(t('fuxiHall.errors.invalid'))
      return
    }
    saving.value = true
    try {
      await save()
      formSnapshot = ''
      open.value = false
      ElMessage.success(t('fuxiHall.manage.saveSuccess'))
      emit('saved')
    } catch (error) {
      ElMessage.error(errorMessage(error))
    } finally {
      saving.value = false
    }
  }

  // Snapshot after the dialog has opened: the rich-text editor normalizes its HTML on creation,
  // so an earlier snapshot would make every untouched card look modified.
  let formSnapshot = ''
  const serializeForm = () => JSON.stringify([form, titleTagInput.value])
  function snapshot() {
    formSnapshot = serializeForm()
  }
  async function requestClose(done: () => void = () => (open.value = false)) {
    if (saving.value) return
    if (formSnapshot && serializeForm() !== formSnapshot) {
      try {
        await ElMessageBox.confirm(t('fuxiHall.manage.discardConfirm'), t('common.tips'), {
          type: 'warning',
          confirmButtonText: t('common.confirm'),
          cancelButtonText: t('common.cancel')
        })
      } catch {
        return
      }
    }
    formSnapshot = ''
    done()
  }

  function addTitleTag() {
    const nextTag = titleTagInput.value.trim()
    if (nextTag && !form.title_tags.includes(nextTag)) {
      if (form.title_tags.length >= TITLE_TAG_MAX) {
        ElMessage.warning(t('fuxiHall.errors.titleTags'))
        return
      }
      form.title_tags.push(nextTag)
    }
    titleTagInput.value = ''
  }
  function removeTitleTag(tag: string) {
    form.title_tags = form.title_tags.filter((item) => item !== tag)
  }

  defineExpose({ openCreate, openEdit, previewCard })
</script>

<style scoped>
  .fx-editor__grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 0 16px;
  }
  .fx-editor__tag-input {
    display: flex;
    gap: 8px;
    align-items: center;
    width: 100%;
  }
  .fx-editor__tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 8px;
  }
  .fx-editor__offsets {
    grid-column: 1 / -1;
  }
  .fx-editor__offsets > p {
    font-size: 12px;
    color: var(--el-text-color-secondary);
    margin: 8px 0 12px;
  }
  .fx-editor__offsets > div {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
  }
  @media (max-width: 768px) {
    .fx-editor__tag-input {
      flex-direction: column;
      align-items: stretch;
    }
  }
</style>

<style>
  /* The dialog is teleported to <body>, so this block is unscoped. It keeps the whole dialog
     within one screen and scrolls only the form, leaving the save button always visible. */
  .fuxi-hall-card-dialog {
    display: flex;
    flex-direction: column;
    max-height: 92vh;
    margin-bottom: 0;
  }
  .fuxi-hall-card-dialog .el-dialog__body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
</style>
