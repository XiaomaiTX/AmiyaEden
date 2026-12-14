<template>
  <template v-if="kind === 'alt' || showSeatGuide">
    <I18nT
      :keypath="kind === 'alt' ? 'admissions.altHint' : 'admissions.seatHint'"
      tag="p"
      scope="global"
      :class="{ 'alt-reminder': kind === 'alt' }"
    >
      <template #seat>
        <a v-if="seatDirectory" :href="seatDirectory" target="_blank" rel="noreferrer">{{
          t('admissions.seat')
        }}</a>
        <span v-else>{{ t('admissions.seat') }}</span>
      </template>
    </I18nT>
    <p v-if="recruitGuide" class="recruit-guide">
      <a :href="recruitGuide" target="_blank" rel="noreferrer">{{
        t('admissions.recruitGuide')
      }}</a>
    </p>
  </template>
</template>

<script setup lang="ts">
  import { I18nT, useI18n } from 'vue-i18n'
  import type { AdmissionKind } from '@/api/generated/client'
  import { useSysConfigStore } from '@/store/modules/sys-config'

  // showSeatGuide：目标材料要求包含联盟 SeAT 截图时才展示强制绑定说明（小号申请恒显示）。
  defineProps<{ kind: AdmissionKind; showSeatGuide: boolean }>()
  const { t } = useI18n()
  const sysConfigStore = useSysConfigStore()

  const seatDirectory = computed(() => sysConfigStore.publicLinks.seat_directory)
  const recruitGuide = computed(() => sysConfigStore.publicLinks.recruit_guide)
</script>

<style scoped>
  a {
    color: var(--el-color-primary);
    text-decoration: underline;
  }
  .alt-reminder {
    color: var(--el-color-danger);
    font-weight: 600;
  }
  .recruit-guide {
    margin-top: 8px;
  }
</style>
