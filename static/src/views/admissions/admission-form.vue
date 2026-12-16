<template>
  <p v-if="!eligible" role="alert">{{ t('admissions.denied') }}</p>
  <form v-else class="admission-form" @submit.prevent="submit(mustResubmit)">
    <p
      >{{ t(kind === 'alt' ? 'admissions.altBindHint' : 'admissions.bindHint') }}
      <RouterLink to="/characters">{{ t('admissions.bind') }}</RouterLink></p
    >
    <AdmissionInstructions :kind="kind" :show-seat-guide="requiresSeatProfile" />
    <div v-if="kind === 'alt'"
      ><h3>{{ t('admissions.contacts') }}</h3
      ><p
        ><span v-if="context.qq">QQ: {{ context.qq }}</span>
        <span v-if="context.discord_id">Discord: {{ context.discord_id }}</span></p
      ></div
    >
    <label class="target-field"
      ><span>{{ t('admissions.target') }}</span
      ><ElSelect
        v-model="target"
        :aria-label="t('admissions.target')"
        :disabled="busy || !context.targets.length"
        :placeholder="context.targets.length ? undefined : t('admissions.noTargets')"
        ><ElOption
          v-for="item in context.targets"
          :key="item.corporation_id"
          :value="item.corporation_id"
          :label="item.name" /></ElSelect
    ></label>
    <fieldset
      ><legend>{{ t('admissions.characters') }}</legend
      ><div class="character-list"
        ><label
          v-for="char in context.characters"
          :key="char.character_id"
          class="character-option"
          :class="{
            'is-selected': selected.includes(char.character_id),
            'is-disabled': busy || char.corporation_id === target
          }"
          :title="char.character_name"
          ><input
            v-model="selected"
            type="checkbox"
            :value="char.character_id"
            :disabled="busy || char.corporation_id === target"
          /><img
            class="character-portrait"
            :src="buildEveCharacterPortraitUrl(char.character_id, 64)"
            alt=""
            width="28"
            height="28"
            loading="lazy"
          /><span class="character-name">{{ char.character_name }}</span></label
        ></div
      ></fieldset
    >
    <label v-if="kind === 'alt'" class="target-field">
      <span>{{ t('admissions.note') }}</span>
      <ElInput
        v-model="note"
        type="textarea"
        :rows="5"
        :maxlength="2000"
        show-word-limit
        :aria-label="t('admissions.note')"
        :placeholder="t('admissions.noteHint')"
        :disabled="busy"
      />
    </label>
    <template v-if="kind === 'new_member' && evidenceKinds.length">
      <div class="evidence-grid"
        ><div v-for="item in evidenceKinds" :key="item" class="upload-field"
          ><span
            ><span class="required-marker" aria-hidden="true">*</span>
            {{ t(`admissions.${item}`) }} ({{ t('admissions.required') }})</span
          >
          <input
            hidden
            :id="`${fieldId}-${item}`"
            type="file"
            accept="image/jpeg,image/png"
            :aria-label="t(`admissions.${item}`)"
            aria-required="true"
            :disabled="busy"
            @change="choose(item, $event)" />
          <div class="flex flex-wrap gap-2">
            <ElButton :disabled="busy" @click="pick(item)"
              >{{ t(files[item] ? 'common.replaceFile' : 'common.chooseFile') }} ·
              {{ t(`admissions.${item}`) }}</ElButton
            >
            <ElButton v-if="files[item]" :disabled="busy" @click="remove(item)">{{
              t('common.removeFile')
            }}</ElButton>
          </div>
          <span role="status" class="[overflow-wrap:anywhere]">{{ names[item] }}</span>
          <EvidenceImage v-if="files[item]" :kind="item" :blob="files[item]" /></div
      ></div>
    </template>
    <p v-if="error" role="alert" class="error">{{ t(error) }}</p>
    <div class="actions"
      ><ElButton type="primary" native-type="submit" :loading="busy" :disabled="!canSubmit">{{
        t(
          mustResubmit
            ? 'admissions.resubmit'
            : application
              ? 'admissions.save'
              : 'admissions.submit'
        )
      }}</ElButton
      ><ElButton
        v-if="application?.status === 'rejected' && !mustResubmit"
        :disabled="!canSubmit"
        @click="submit(true)"
        >{{ t('admissions.resubmit') }}</ElButton
      ></div
    >
  </form>
</template>
<script setup lang="ts">
  import { ref, computed, h, watch, useId } from 'vue'
  import { useI18n } from 'vue-i18n'
  import { ElMessageBox } from 'element-plus'
  import { saveAdmission } from '@/api/admissions'
  import { canAccessAdmission, compressAdmissionImage } from '@/utils/admissions'
  import { buildEveCharacterPortraitUrl } from '@/utils/eve-image'
  import type {
    AdmissionApplication,
    AdmissionContext,
    AdmissionKind,
    AdmissionEvidenceKind as EvidenceKind
  } from '@/api/generated/client'
  import { requiredEvidenceFor } from './evidence-requirements'
  import EvidenceImage from './evidence-image.vue'
  import AdmissionInstructions from './admission-instructions.vue'
  const props = defineProps<{
    context: AdmissionContext
    kind: AdmissionKind
    application?: AdmissionApplication
  }>()
  const emit = defineEmits<{ saved: [id: number] }>()
  const { t } = useI18n()
  const targetChoice = ref<number>()
  const selectedTarget = computed(() => {
    const id = targetChoice.value ?? props.application?.target_corporation_id
    return id === undefined
      ? props.context.targets[0]
      : props.context.targets.find((item) => item.corporation_id === id)
  })
  const target = computed({
    get: () => selectedTarget.value?.corporation_id,
    set: (id) => {
      targetChoice.value = id
    }
  })
  const selected = ref(props.application?.characters.map((char) => char.character_id) ?? [])
  const fieldId = useId()
  const names = ref<Partial<Record<EvidenceKind, string>>>({})
  function pick(kind: EvidenceKind) {
    document.getElementById(`${fieldId}-${kind}`)?.click()
  }
  function remove(kind: EvidenceKind) {
    delete files.value[kind]
    delete names.value[kind]
    error.value = ''
  }
  const files = ref<Partial<Record<EvidenceKind, Blob>>>({})
  const note = ref(props.application?.note ?? '')
  const busy = ref(false)
  const error = ref('')
  const canSubmit = computed(() => !busy.value && !!selectedTarget.value && !!selected.value.length)
  watch(target, () => {
    selected.value = []
  })
  const eligible = computed(() => canAccessAdmission(props.context, props.kind))
  const mustResubmit = computed(
    () =>
      props.kind === 'new_member' &&
      props.application?.status === 'rejected' &&
      !!props.application.evidence_expires_at &&
      Date.parse(props.application.evidence_expires_at) <= Date.now()
  )
  const evidenceKinds = computed<EvidenceKind[]>(() =>
    // 新增/显式换目标按目标当前要求；同目标编辑或重提沿用申请快照。
    requiredEvidenceFor({
      application: props.application,
      applicationTargetId: props.application?.target_corporation_id,
      selectedTargetId: target.value,
      target: selectedTarget.value
    })
  )
  const requiresSeatProfile = computed(
    () => props.kind === 'new_member' && evidenceKinds.value.includes('seat_profile')
  )
  function errorKey(value: unknown) {
    return value instanceof Error && value.message.startsWith('admissions.errors.')
      ? value.message
      : 'admissions.errors.internal'
  }
  async function choose(kind: EvidenceKind, event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    busy.value = true
    error.value = ''
    try {
      files.value[kind] = await compressAdmissionImage(file)
      names.value[kind] = file.name
    } catch (value) {
      error.value = errorKey(value)
    } finally {
      busy.value = false
    }
  }
  // 首次提交与补正重提前确认申请人已在游戏内提交入团申请；修改待处理申请不再询问。
  async function confirmInGameApplication(corporation: string) {
    try {
      await ElMessageBox.confirm(
        h('div', [
          h('p', t('admissions.submitConfirmHint')),
          h('p', h('strong', t('admissions.submitConfirm', { corporation })))
        ]),
        t('admissions.submitConfirmTitle'),
        {
          type: 'warning',
          confirmButtonText: t('admissions.submitConfirmOk'),
          cancelButtonText: t('admissions.submitConfirmCancel')
        }
      )
      return true
    } catch {
      return false
    }
  }
  async function submit(resubmit: boolean) {
    const corporation = selectedTarget.value
    if (!canSubmit.value || !corporation) return
    busy.value = true
    error.value = ''
    try {
      if ((!props.application || resubmit) && !(await confirmInGameApplication(corporation.name)))
        return
      if (target.value !== corporation.corporation_id || !selected.value.length) return
      const payloadFiles: Partial<Record<EvidenceKind, Blob>> = {}
      // 只提交当前要求内的材料，换目标后残留的旧上传不会外发。
      for (const kind of evidenceKinds.value) {
        const blob = files.value[kind]
        if (blob) payloadFiles[kind] = blob
      }
      const result = await saveAdmission(
        {
          kind: props.kind,
          target_corporation_id: corporation.corporation_id,
          character_ids: selected.value,
          ...(props.kind === 'alt' ? { note: note.value } : {}),
          expected_version: props.application?.version ?? 0
        },
        payloadFiles,
        props.application?.id,
        resubmit
      )
      emit('saved', result.id)
    } catch (value) {
      error.value = errorKey(value)
    } finally {
      busy.value = false
    }
  }
</script>
<style scoped>
  .admission-form {
    display: grid;
    gap: 24px;
  }
  .target-field,
  .upload-field {
    display: grid;
    gap: 10px;
  }
  h3,
  legend {
    font-weight: 600;
  }
  fieldset {
    min-width: 0;
  }
  .character-list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
    gap: 8px;
    max-width: 960px;
    margin-top: 8px;
  }
  .character-option {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    min-height: 44px;
    padding: 7px 10px;
    border: 1px solid var(--el-color-primary-light-5);
    border-radius: 999px;
    background: var(--el-color-primary-light-9);
    cursor: pointer;
  }
  .character-option:hover:not(.is-disabled) {
    border-color: var(--el-color-primary);
    background: var(--el-color-primary-light-8);
  }
  .character-option.is-selected:not(.is-disabled) {
    border-color: var(--el-color-primary);
    background: var(--el-color-primary-light-8);
    box-shadow: inset 0 0 0 1px var(--el-color-primary);
  }
  .character-option:focus-within {
    outline: 2px solid var(--el-color-primary);
    outline-offset: 2px;
  }
  .character-option.is-disabled {
    border-color: var(--el-border-color);
    background: var(--el-fill-color-light);
    color: var(--el-text-color-secondary);
    cursor: not-allowed;
  }
  .character-option input {
    flex-shrink: 0;
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: var(--el-color-primary);
    cursor: inherit;
  }
  .character-option .character-portrait {
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    object-fit: cover;
  }
  .character-option.is-disabled .character-portrait {
    opacity: 0.5;
    filter: grayscale(1);
  }
  .character-name {
    overflow: hidden;
    font-size: 13px;
    font-weight: 500;
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .required-marker,
  .error {
    color: var(--el-color-danger);
    font-weight: 600;
  }
  .evidence-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
  }
  .upload-field {
    padding: 16px;
    border: 1px solid var(--el-border-color);
    border-radius: 6px;
  }
  img {
    max-width: 100%;
    max-height: 512px;
    object-fit: contain;
    object-position: left;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }
  a {
    color: var(--el-color-primary);
  }
  @media (max-width: 720px) {
    .evidence-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .character-option:focus-within {
    outline: 2px solid var(--el-color-primary);
    outline-offset: 2px;
  }
  .upload-field .el-button {
    height: auto;
    white-space: normal;
    overflow-wrap: anywhere;
  }
</style>
