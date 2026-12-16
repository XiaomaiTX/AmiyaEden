<!-- ESI 自动权限映射管理 -->
<template>
  <div>
    <!-- 页头操作区 -->
    <div class="mb-4">
      <div class="flex flex-wrap gap-2 items-center justify-between">
        <div>
          <div class="text-base font-semibold">{{ t('autoRolePage.title') }}</div>
          <div class="mt-1 text-sm text-gray-500">
            {{ t('autoRolePage.description') }}
          </div>
        </div>
        <ElButton plain :loading="syncLoading" @click="handleTriggerSync">
          {{ t('autoRolePage.triggerSync') }}
        </ElButton>
      </div>
    </div>

    <ElTabs v-model="activeTab">
      <!-- ─── Tab 1：军团职位映射 ─── -->
      <ElTabPane :label="t('autoRolePage.tabs.esiRole')" name="esi-role">
        <div class="flex flex-wrap gap-2 items-center justify-between mb-3">
          <span class="text-sm text-gray-500">
            {{ t('autoRolePage.descriptions.esiRole') }}
          </span>
          <ElButton type="primary" :icon="Plus" @click="openEsiRoleDialog">
            {{ t('autoRolePage.addMapping') }}
          </ElButton>
        </div>

        <ElTable v-loading="esiRoleLoading" :data="esiRoleMappings" stripe>
          <ElTableColumn :label="t('autoRolePage.columns.index')" type="index" width="60" />
          <ElTableColumn :label="t('autoRolePage.columns.esiRole')" prop="esi_role" min-width="200">
            <template #default="{ row }">
              <ElTag size="small" type="warning" effect="plain">{{ row.esi_role }}</ElTag>
            </template>
          </ElTableColumn>
          <ElTableColumn :label="t('autoRolePage.columns.mappedRole')" min-width="200">
            <template #default="{ row }">
              <ElTag size="small" :type="getRoleTagType(row.role_code)" effect="dark">
                {{ row.role_name || row.role_code }}
              </ElTag>
              <span class="ml-1 text-xs text-gray-400">{{ row.role_code }}</span>
            </template>
          </ElTableColumn>
          <ElTableColumn :label="t('common.createdAt')" prop="created_at" width="180">
            <template #default="{ row }">
              {{ formatTime(row.created_at) }}
            </template>
          </ElTableColumn>
          <ElTableColumn :label="t('common.operation')" width="100" fixed="right">
            <template #default="{ row }">
              <ElPopconfirm
                :title="t('autoRolePage.deleteConfirm')"
                :confirm-button-text="t('common.delete')"
                :cancel-button-text="t('common.cancel')"
                @confirm="handleDeleteEsiRole(row.id)"
              >
                <template #reference>
                  <ElButton size="small" type="danger" plain>{{ t('common.delete') }}</ElButton>
                </template>
              </ElPopconfirm>
            </template>
          </ElTableColumn>
        </ElTable>
      </ElTabPane>

      <!-- ─── Tab 2：头衔映射 ─── -->
      <ElTabPane :label="t('autoRolePage.tabs.title')" name="title">
        <div class="flex flex-wrap gap-2 items-center justify-between mb-3">
          <span class="text-sm text-gray-500">
            {{ t('autoRolePage.descriptions.title') }}
          </span>
          <ElButton type="primary" :icon="Plus" @click="openTitleDialog">
            {{ t('autoRolePage.addMapping') }}
          </ElButton>
        </div>

        <ElTable v-loading="titleLoading" :data="titleMappings" stripe>
          <ElTableColumn :label="t('autoRolePage.columns.index')" type="index" width="60" />
          <ElTableColumn
            :label="t('autoRolePage.columns.corporationId')"
            prop="corporation_id"
            width="160"
          >
            <template #default="{ row }">
              {{ row.corporation_name || row.corporation_id }}
            </template>
          </ElTableColumn>
          <ElTableColumn :label="t('autoRolePage.columns.titleId')" prop="title_id" width="100" />
          <ElTableColumn
            :label="t('autoRolePage.columns.titleName')"
            prop="title_name"
            min-width="180"
            show-overflow-tooltip
          >
            <template #default="{ row }">
              <span v-if="row.title_name" class="text-orange-400">{{ row.title_name }}</span>
              <span v-else class="text-gray-400">—</span>
            </template>
          </ElTableColumn>
          <ElTableColumn :label="t('autoRolePage.columns.mappedRole')" min-width="180">
            <template #default="{ row }">
              <ElTag size="small" :type="getRoleTagType(row.role_code)" effect="dark">
                {{ row.role_name || row.role_code }}
              </ElTag>
              <span class="ml-1 text-xs text-gray-400">{{ row.role_code }}</span>
            </template>
          </ElTableColumn>
          <ElTableColumn :label="t('common.createdAt')" prop="created_at" width="180">
            <template #default="{ row }">
              {{ formatTime(row.created_at) }}
            </template>
          </ElTableColumn>
          <ElTableColumn :label="t('common.operation')" width="100" fixed="right">
            <template #default="{ row }">
              <ElPopconfirm
                :title="t('autoRolePage.deleteConfirm')"
                :confirm-button-text="t('common.delete')"
                :cancel-button-text="t('common.cancel')"
                @confirm="handleDeleteTitle(row.id)"
              >
                <template #reference>
                  <ElButton size="small" type="danger" plain>{{ t('common.delete') }}</ElButton>
                </template>
              </ElPopconfirm>
            </template>
          </ElTableColumn>
        </ElTable>
      </ElTabPane>
    </ElTabs>

    <!-- ─── 新增 ESI 职权映射对话框 ─── -->
    <ElDialog
      v-model="esiRoleDialogVisible"
      :title="t('autoRolePage.createEsiRoleTitle')"
      width="460px"
      destroy-on-close
    >
      <ElForm
        ref="esiRoleFormRef"
        :model="esiRoleForm"
        :rules="esiRoleFormRules"
        label-width="100px"
      >
        <ElFormItem :label="t('autoRolePage.fields.esiRole')" prop="esi_role">
          <ElSelect
            v-model="esiRoleForm.esi_role"
            :placeholder="t('autoRolePage.placeholders.esiRole')"
            filterable
            style="width: 100%"
          >
            <ElOption v-for="role in allEsiRoles" :key="role" :label="role" :value="role" />
          </ElSelect>
        </ElFormItem>
        <ElFormItem :label="t('autoRolePage.fields.systemRole')" prop="role_code">
          <ElSelect
            v-model="esiRoleForm.role_code"
            :placeholder="t('autoRolePage.placeholders.systemRole')"
            filterable
            style="width: 100%"
          >
            <ElOption
              v-for="role in allSystemRoles"
              :key="role.code"
              :label="role.name"
              :value="role.code"
            >
              <span>{{ role.name }}</span>
              <span class="ml-2 text-xs text-gray-400">{{ role.code }}</span>
            </ElOption>
          </ElSelect>
        </ElFormItem>
      </ElForm>
      <template #footer>
        <ElButton @click="esiRoleDialogVisible = false">{{ t('common.cancel') }}</ElButton>
        <ElButton type="primary" :loading="esiRoleSubmitting" @click="handleCreateEsiRole">
          {{ t('common.confirm') }}
        </ElButton>
      </template>
    </ElDialog>

    <!-- ─── 新增头衔映射对话框 ─── -->
    <ElDialog
      v-model="titleDialogVisible"
      :title="t('autoRolePage.createTitleTitle')"
      width="480px"
      destroy-on-close
    >
      <ElForm ref="titleFormRef" :model="titleForm" :rules="titleFormRules" label-width="100px">
        <ElFormItem :label="t('autoRolePage.fields.title')" prop="title_key">
          <ElSelect
            v-model="titleForm.title_key"
            filterable
            :placeholder="t('autoRolePage.placeholders.title')"
            style="width: 100%"
            @change="onTitleKeyChange"
          >
            <ElOption
              v-for="t in allCorpTitles"
              :key="`${t.corporation_id}_${t.title_id}`"
              :label="t.title_name || $t('autoRolePage.titleFallback', { id: t.title_id })"
              :value="`${t.corporation_id}_${t.title_id}`"
            >
              <div class="flex flex-wrap gap-2 items-center justify-between">
                <span>{{
                  t.title_name || $t('autoRolePage.titleFallback', { id: t.title_id })
                }}</span>
                <span class="ml-3 text-xs text-gray-400">
                  {{
                    t.corporation_name || $t('autoRolePage.corpFallback', { id: t.corporation_id })
                  }}
                </span>
              </div>
            </ElOption>
          </ElSelect>
        </ElFormItem>
        <ElFormItem :label="t('autoRolePage.fields.systemRole')" prop="role_code">
          <ElSelect
            v-model="titleForm.role_code"
            :placeholder="t('autoRolePage.placeholders.systemRole')"
            filterable
            style="width: 100%"
          >
            <ElOption
              v-for="role in allSystemRoles"
              :key="role.code"
              :label="role.name"
              :value="role.code"
            >
              <span>{{ role.name }}</span>
              <span class="ml-2 text-xs text-gray-400">{{ role.code }}</span>
            </ElOption>
          </ElSelect>
        </ElFormItem>
      </ElForm>
      <template #footer>
        <ElButton @click="titleDialogVisible = false">{{ t('common.cancel') }}</ElButton>
        <ElButton type="primary" :loading="titleSubmitting" @click="handleCreateTitle">{{
          t('common.confirm')
        }}</ElButton>
      </template>
    </ElDialog>
  </div>
</template>

<script setup lang="ts">
  import type {
    AutoRoleCorpTitle,
    AutoRoleEsiRoleMapping,
    AutoRoleEsiTitleMapping,
    SystemRoleDefinition
  } from '@/api/generated/client'
  import { ref, onMounted } from 'vue'
  import { Plus } from '@element-plus/icons-vue'
  import type { FormInstance, FormRules } from 'element-plus'
  import { useI18n } from 'vue-i18n'
  import { formatTime } from '@utils/common'
  import {
    createEsiRoleMapping,
    createEsiTitleMapping,
    deleteAutoRoleEsiRoleMapping,
    deleteAutoRoleEsiTitleMapping,
    getAllEsiRoles,
    listCorpTitles,
    listEsiRoleMappings,
    listEsiTitleMappings,
    listRoleDefinitions,
    triggerAutoRoleSync
  } from '@/api/generated/client'
  import { unwrapContract } from '@/api/response'

  defineOptions({ name: 'AutoRole' })
  const { t } = useI18n()

  type EsiRoleMapping = AutoRoleEsiRoleMapping
  type EsiTitleMapping = AutoRoleEsiTitleMapping
  type RoleDefinition = SystemRoleDefinition
  type CorpTitleInfo = AutoRoleCorpTitle

  // ─── Tab ───
  const activeTab = ref('esi-role')

  // ─── 职权标签颜色 ───
  const CODE_TYPE: Record<string, string> = {
    super_admin: 'danger',
    admin: 'warning',
    srp: '',
    fc: '',
    senior_fc: 'warning',
    captain: 'primary',
    user: 'success',
    guest: 'info'
  }
  function getRoleTagType(code: string) {
    return (CODE_TYPE[code] ?? '') as any
  }

  // ─── 基础数据 ───
  const allEsiRoles = ref<string[]>([])
  const allSystemRoles = ref<RoleDefinition[]>([])
  const allCorpTitles = ref<CorpTitleInfo[]>([])

  async function loadBaseData() {
    const [esiRoles, systemRoles, corpTitles] = await Promise.all([
      unwrapContract(getAllEsiRoles()),
      unwrapContract(listRoleDefinitions()),
      unwrapContract(listCorpTitles()).then((data) => data ?? [])
    ])
    allEsiRoles.value = esiRoles
    // 过滤掉 super_admin（文档规定不可映射）
    allSystemRoles.value = systemRoles.filter((r) => !['super_admin', 'recruiter'].includes(r.code))
    allCorpTitles.value = corpTitles
  }

  // ─── ESI 职权映射 ───
  const esiRoleMappings = ref<EsiRoleMapping[]>([])
  const esiRoleLoading = ref(false)

  async function loadEsiRoleMappings() {
    esiRoleLoading.value = true
    try {
      esiRoleMappings.value = await unwrapContract(listEsiRoleMappings())
    } finally {
      esiRoleLoading.value = false
    }
  }

  async function handleDeleteEsiRole(id: number) {
    try {
      await unwrapContract(deleteAutoRoleEsiRoleMapping(id))
      ElMessage.success(t('autoRolePage.deleteSuccess'))
      await loadEsiRoleMappings()
    } catch (e: any) {
      ElMessage.error(e?.message ?? t('autoRolePage.deleteFailed'))
    }
  }

  // ─── 新增 ESI 职权映射 ───
  const esiRoleDialogVisible = ref(false)
  const esiRoleSubmitting = ref(false)
  const esiRoleFormRef = ref<FormInstance>()
  const esiRoleForm = reactive({
    esi_role: '',
    role_code: '' as string
  })
  const esiRoleFormRules: FormRules = {
    esi_role: [{ required: true, message: t('autoRolePage.rules.esiRole'), trigger: 'change' }],
    role_code: [{ required: true, message: t('autoRolePage.rules.systemRole'), trigger: 'change' }]
  }

  function openEsiRoleDialog() {
    esiRoleForm.esi_role = ''
    esiRoleForm.role_code = ''
    esiRoleDialogVisible.value = true
  }

  async function handleCreateEsiRole() {
    if (!esiRoleFormRef.value) return
    await esiRoleFormRef.value.validate()
    esiRoleSubmitting.value = true
    try {
      await unwrapContract(
        createEsiRoleMapping({
          esi_role: esiRoleForm.esi_role,
          role_code: esiRoleForm.role_code
        })
      )
      ElMessage.success(t('autoRolePage.mappingCreated'))
      esiRoleDialogVisible.value = false
      await loadEsiRoleMappings()
    } catch (e: any) {
      ElMessage.error(e?.message ?? t('autoRolePage.createFailed'))
    } finally {
      esiRoleSubmitting.value = false
    }
  }

  // ─── 头衔映射 ───
  const titleMappings = ref<EsiTitleMapping[]>([])
  const titleLoading = ref(false)

  async function loadTitleMappings() {
    titleLoading.value = true
    try {
      titleMappings.value = await unwrapContract(listEsiTitleMappings())
    } finally {
      titleLoading.value = false
    }
  }

  async function handleDeleteTitle(id: number) {
    try {
      await unwrapContract(deleteAutoRoleEsiTitleMapping(id))
      ElMessage.success(t('autoRolePage.deleteSuccess'))
      await loadTitleMappings()
    } catch (e: any) {
      ElMessage.error(e?.message ?? t('autoRolePage.deleteFailed'))
    }
  }

  // ─── 新增头衔映射 ───
  const titleDialogVisible = ref(false)
  const titleSubmitting = ref(false)
  const titleFormRef = ref<FormInstance>()
  const titleForm = reactive({
    title_key: '',
    corporation_id: 0,
    title_id: 0,
    title_name: '',
    role_code: '' as string
  })
  const titleFormRules: FormRules = {
    title_key: [{ required: true, message: t('autoRolePage.rules.title'), trigger: 'change' }],
    role_code: [{ required: true, message: t('autoRolePage.rules.systemRole'), trigger: 'change' }]
  }

  function onTitleKeyChange(key: string) {
    const t = allCorpTitles.value.find((t) => `${t.corporation_id}_${t.title_id}` === key)
    if (t) {
      titleForm.corporation_id = t.corporation_id
      titleForm.title_id = t.title_id
      titleForm.title_name = t.title_name
    }
  }

  function openTitleDialog() {
    titleForm.title_key = ''
    titleForm.corporation_id = 0
    titleForm.title_id = 0
    titleForm.title_name = ''
    titleForm.role_code = ''
    titleDialogVisible.value = true
  }

  async function handleCreateTitle() {
    if (!titleFormRef.value) return
    await titleFormRef.value.validate()
    titleSubmitting.value = true
    try {
      await unwrapContract(
        createEsiTitleMapping({
          corporation_id: titleForm.corporation_id,
          title_id: titleForm.title_id,
          title_name: titleForm.title_name || undefined,
          role_code: titleForm.role_code
        })
      )
      ElMessage.success(t('autoRolePage.mappingCreated'))
      titleDialogVisible.value = false
      await loadTitleMappings()
    } catch (e: any) {
      ElMessage.error(e?.message ?? t('autoRolePage.createFailed'))
    } finally {
      titleSubmitting.value = false
    }
  }

  // ─── 手动触发同步 ───
  const syncLoading = ref(false)

  async function handleTriggerSync() {
    syncLoading.value = true
    try {
      await unwrapContract(triggerAutoRoleSync())
      ElMessage.success(t('autoRolePage.syncTriggered'))
    } catch (e: any) {
      ElMessage.error(e?.message ?? t('autoRolePage.syncFailed'))
    } finally {
      syncLoading.value = false
    }
  }

  // ─── 初始化 ───
  onMounted(() => {
    Promise.all([loadBaseData(), loadEsiRoleMappings(), loadTitleMappings()])
  })
</script>
