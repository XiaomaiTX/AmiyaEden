<!-- 系统管理 - 基础配置 -->
<template>
  <div class="basic-config-page">
    <ElCard shadow="never" style="margin-bottom: 16px">
      <template #header>
        <h2 class="section-title">{{ $t('system.basicConfig.displayLabels') }}</h2>
      </template>
      <ElForm
        :model="displayLabelsForm"
        label-position="top"
        style="max-width: 680px"
        v-loading="loadingDisplayLabels"
      >
        <ElFormItem :label="$t('system.basicConfig.walletLabel')">
          <ElInput
            v-model="displayLabelsForm.wallet_label"
            :placeholder="$t('system.basicConfig.defaultWalletLabel')"
            maxlength="40"
            clearable
            :disabled="!canManageBasicConfig || savingDisplayLabels"
          />
        </ElFormItem>
        <ElFormItem :label="$t('system.basicConfig.hallLabel')">
          <ElInput
            v-model="displayLabelsForm.hall_label"
            :placeholder="$t('system.basicConfig.defaultHallLabel')"
            maxlength="40"
            clearable
            :disabled="!canManageBasicConfig || savingDisplayLabels"
          />
        </ElFormItem>
        <ElFormItem>
          <div class="form-hint">{{ $t('system.basicConfig.displayLabelsHint') }}</div>
        </ElFormItem>
        <ElFormItem>
          <ElButton
            v-if="canManageBasicConfig"
            type="primary"
            :loading="savingDisplayLabels"
            :disabled="loadingDisplayLabels || displayLabelsLoadFailed"
            @click="handleSaveDisplayLabels"
          >
            {{ $t('system.basicConfig.save') }}
          </ElButton>
        </ElFormItem>
      </ElForm>
    </ElCard>
    <ElCard shadow="never">
      <template #header>
        <h2 class="section-title">{{ $t('system.basicConfig.allowCorporations') }}</h2>
      </template>

      <ElAlert
        v-if="allowCorpsLoadFailed"
        :title="$t('system.basicConfig.allowCorporationsLoadFailed')"
        type="warning"
        :closable="false"
        show-icon
      />
      <ElForm
        :model="allowCorpsForm"
        label-position="top"
        style="max-width: 680px"
        v-loading="loadingAllowCorpsConfig"
      >
        <ElFormItem
          :label="$t('system.basicConfig.allowCorporationsLabel')"
          prop="allow_corporations"
        >
          <ElInput
            v-model="allowCorpsInput"
            type="textarea"
            :rows="6"
            clearable
            :disabled="loadingAllowCorpsConfig || savingAllowCorps"
            :placeholder="
              $t(
                allowCorpsLoadFailed
                  ? 'system.basicConfig.allowCorporationsReplacePlaceholder'
                  : 'system.basicConfig.allowCorporationsPlaceholder'
              )
            "
          />
          <div class="form-hint">
            {{ $t('system.basicConfig.allowCorporationsHint') }}
          </div>
          <div
            v-if="!allowCorpsLoadFailed && !loadingAllowCorpsConfig"
            class="saved-corporations-block"
          >
            <div class="saved-corporations-title">
              {{ $t('system.basicConfig.savedCorporations') }}
            </div>
            <div class="saved-corporations-tags">
              <ElTag
                v-for="corporationID in allowCorpsForm.allow_corporations"
                :key="corporationID"
                size="small"
                type="info"
              >
                {{ formatCorporationDisplay(corporationID) }}
              </ElTag>
            </div>
          </div>
        </ElFormItem>

        <ElFormItem>
          <ElButton
            type="primary"
            :loading="savingAllowCorps"
            :disabled="loadingAllowCorpsConfig"
            @click="handleSaveAllowCorps"
          >
            {{
              $t(
                allowCorpsLoadFailed
                  ? 'system.basicConfig.allowCorporationsReplace'
                  : 'system.basicConfig.save'
              )
            }}
          </ElButton>
        </ElFormItem>
      </ElForm>
    </ElCard>

    <ElCard shadow="never" style="margin-top: 16px">
      <template #header>
        <h2 class="section-title">{{ $t('system.basicConfig.mumbleConfig') }}</h2>
      </template>
      <ElForm
        :model="mumbleForm"
        label-position="top"
        style="max-width: 760px"
        v-loading="loadingMumble"
      >
        <ElFormItem :label="$t('system.basicConfig.mumbleServerUrl')">
          <ElInput
            v-model="mumbleForm.server_url"
            clearable
            placeholder="http://go-mumble-server:64730"
          />
        </ElFormItem>
        <ElFormItem :label="$t('system.basicConfig.mumbleNodes')">
          <div class="flex w-full flex-col gap-3">
            <div
              v-for="(node, index) in mumbleForm.public_nodes"
              :key="index"
              class="flex flex-col gap-2 sm:flex-row sm:items-center"
            >
              <ElInput
                v-model="node.name"
                maxlength="64"
                :placeholder="$t('system.basicConfig.mumbleNodeName')"
                style="width: 160px"
              />
              <ElInput
                v-model="node.description"
                maxlength="256"
                :placeholder="$t('system.basicConfig.mumbleNodeDescription')"
                style="width: 200px"
              />
              <ElInput
                v-model="node.address"
                clearable
                :placeholder="$t('system.basicConfig.mumbleNodeAddress')"
                class="min-w-0 flex-1"
              />
              <ElInputNumber
                v-model="node.port"
                :min="0"
                :max="65535"
                :placeholder="$t('system.basicConfig.mumbleNodePort')"
              />
              <ElButton type="danger" plain @click="removeMumbleNode(index)">
                {{ $t('system.basicConfig.mumbleNodeRemove') }}
              </ElButton>
            </div>
            <ElButton
              :disabled="mumbleForm.public_nodes.length >= 10"
              style="width: fit-content"
              @click="addMumbleNode"
            >
              {{ $t('system.basicConfig.mumbleNodeAdd') }}
            </ElButton>
          </div>
        </ElFormItem>
        <ElFormItem :label="$t('system.basicConfig.mumbleDisplayNameTemplate')">
          <ElInput
            v-model="mumbleForm.display_name_template"
            clearable
            placeholder="{alliance_ticker}-{corporation_ticker}-{nickname}/{character_name}"
          />
          <div class="form-hint">{{ $t('system.basicConfig.mumbleDisplayNameTemplateHint') }}</div>
        </ElFormItem>
        <ElFormItem :label="$t('system.basicConfig.mumbleServiceToken')">
          <ElInput v-model="mumbleForm.service_token" show-password clearable />
        </ElFormItem>
        <ElFormItem :label="$t('system.basicConfig.mumbleRevalidateToken')">
          <ElInput v-model="mumbleForm.revalidate_token" show-password clearable />
        </ElFormItem>
        <ElFormItem :label="$t('system.basicConfig.mumbleTimeout')">
          <ElInputNumber
            v-model="mumbleForm.revalidate_timeout_ms"
            :min="100"
            :max="10000"
            :step="100"
          />
        </ElFormItem>
        <ElFormItem>
          <div class="form-hint">{{ $t('system.basicConfig.mumbleHint') }}</div>
        </ElFormItem>
        <ElFormItem>
          <ElButton type="primary" :loading="savingMumble" @click="handleSaveMumble">
            {{ $t('system.basicConfig.save') }}
          </ElButton>
        </ElFormItem>
      </ElForm>
    </ElCard>

    <ElCard shadow="never" style="margin-top: 16px">
      <template #header>
        <h2 class="section-title">{{ $t('system.basicConfig.alliancePapConfig') }}</h2>
      </template>
      <ElForm
        :model="alliancePAPForm"
        label-position="top"
        style="max-width: 680px"
        v-loading="loadingAlliancePAP"
      >
        <ElFormItem :label="$t('system.basicConfig.alliancePapBaseUrl')">
          <ElInput v-model="alliancePAPForm.base_url" clearable style="width: 500px" />
        </ElFormItem>
        <ElFormItem :label="$t('system.basicConfig.alliancePapApiKey')">
          <ElInput v-model="alliancePAPForm.api_key" clearable show-password style="width: 400px" />
        </ElFormItem>
        <ElFormItem>
          <ElButton type="primary" :loading="savingAlliancePAP" @click="handleSaveAlliancePAP">
            {{ $t('system.basicConfig.save') }}
          </ElButton>
        </ElFormItem>
      </ElForm>
    </ElCard>

    <ElCard shadow="never" style="margin-top: 16px">
      <template #header>
        <h2 class="section-title">{{ $t('system.basicConfig.sdeConfig') }}</h2>
      </template>

      <ElForm
        :model="sdeForm"
        label-position="top"
        style="max-width: 680px"
        v-loading="loadingSDEConfig"
      >
        <ElAlert
          v-if="sdeStatus.has_update"
          type="warning"
          :closable="false"
          :title="$t('system.basicConfig.sdeUpdateAvailable')"
          class="sde-status-alert"
        />

        <div class="sde-status-grid">
          <div class="sde-status-item">
            <span class="sde-status-label">{{ $t('system.basicConfig.sdeCurrentVersion') }}</span>
            <span class="sde-status-value">{{ sdeStatus.current_version || '-' }}</span>
          </div>
          <div class="sde-status-item">
            <span class="sde-status-label">{{ $t('system.basicConfig.sdeLatestVersion') }}</span>
            <span class="sde-status-value">{{ sdeStatus.latest_version || '-' }}</span>
          </div>
          <div class="sde-status-item">
            <span class="sde-status-label">{{ $t('system.basicConfig.sdeLastCheckAt') }}</span>
            <span class="sde-status-value">{{ formatTimestamp(sdeStatus.last_check_at) }}</span>
          </div>
          <div class="sde-status-item">
            <span class="sde-status-label">{{ $t('system.basicConfig.sdeLastUpdateAt') }}</span>
            <span class="sde-status-value">{{ formatTimestamp(sdeStatus.last_update_at) }}</span>
          </div>
          <div class="sde-status-item">
            <span class="sde-status-label">{{ $t('system.basicConfig.sdeUpdateStage') }}</span>
            <span class="sde-status-value">{{ sdeStatus.update_stage || '-' }}</span>
          </div>
          <div class="sde-status-item sde-status-item--full" v-if="sdeLastError">
            <span class="sde-status-label">{{ $t('system.basicConfig.sdeLastError') }}</span>
            <span class="sde-status-value sde-status-value--error">{{ sdeLastError }}</span>
          </div>
        </div>

        <ElFormItem :label="$t('system.basicConfig.sdeApiKey')" prop="api_key">
          <ElInput
            v-model="sdeForm.api_key"
            clearable
            show-password
            :placeholder="$t('system.basicConfig.sdeApiKeyPlaceholder')"
            style="width: 400px"
          />
        </ElFormItem>

        <ElFormItem :label="$t('system.basicConfig.sdeProxy')" prop="proxy">
          <ElInput
            v-model="sdeForm.proxy"
            clearable
            :placeholder="$t('system.basicConfig.sdeProxyPlaceholder')"
            style="width: 400px"
          />
        </ElFormItem>

        <ElFormItem :label="$t('system.basicConfig.sdeDownloadUrl')" prop="download_url">
          <ElInput
            v-model="sdeForm.download_url"
            clearable
            :placeholder="$t('system.basicConfig.sdeDownloadUrlPlaceholder')"
            style="width: 500px"
          />
        </ElFormItem>

        <ElFormItem>
          <ElButton :loading="checkingSDE" @click="handleCheckSDE">
            {{ $t('system.basicConfig.sdeCheckVersion') }}
          </ElButton>
          <ElButton type="warning" :loading="updatingSDE" @click="handleUpdateSDE">
            {{ $t('system.basicConfig.sdeRunUpdate') }}
          </ElButton>
          <span class="form-hint">{{ $t('system.basicConfig.sdeRunUpdateHint') }}</span>
          <ElButton type="primary" :loading="savingSDE" @click="handleSaveSDE">
            {{ $t('system.basicConfig.save') }}
          </ElButton>
        </ElFormItem>
      </ElForm>
    </ElCard>

    <ElCard shadow="never" style="margin-top: 16px">
      <template #header>
        <h2 class="section-title">{{ $t('system.basicConfig.corporationAccessPolicies') }}</h2>
      </template>

      <ElAlert
        v-if="allowCorpsLoadFailed"
        :title="$t('system.basicConfig.allowCorporationsPolicyUnavailable')"
        type="warning"
        :closable="false"
        show-icon
      />
      <div v-else v-loading="loadingAllowCorpsConfig || loadingCorpPolicies">
        <div class="form-hint">{{ $t('system.basicConfig.corporationAccessPoliciesHint') }}</div>

        <ElFormItem
          :label="$t('system.basicConfig.selectedCorporation')"
          class="corp-policy-selector"
        >
          <ElSelect
            v-model="selectedCorporationId"
            :placeholder="$t('system.basicConfig.selectCorporationToConfigure')"
            style="width: 280px"
          >
            <ElOption
              v-for="corporationID in allowCorpsForm.allow_corporations"
              :key="corporationID"
              :label="formatCorporationDisplay(corporationID)"
              :value="corporationID"
            />
          </ElSelect>
        </ElFormItem>

        <div v-if="selectedPolicy" class="corp-policy-row">
          <div class="corp-policy-header">
            <span>
              {{ $t('system.basicConfig.corporationId') }}: {{ selectedPolicy.corporation_id }}
            </span>
            <ElSwitch
              v-model="selectedPolicy.full_access"
              :active-text="$t('system.basicConfig.fullAccess')"
            />
          </div>

          <ElAlert
            v-if="selectedLegacyCapabilities.length"
            type="warning"
            :closable="false"
            show-icon
            class="corp-policy-legacy-alert"
          >
            <template #title>
              {{ $t('system.basicConfig.corpPolicyLegacyTitle') }}
            </template>
            <template #default>
              {{ $t('system.basicConfig.corpPolicyLegacyDescription') }}
              <span class="corp-policy-legacy-keys">
                {{ selectedLegacyCapabilities.join(', ') }}
              </span>
            </template>
          </ElAlert>

          <div class="corp-capability-groups">
            <div
              v-for="group in visibleCorpCapabilityGroups"
              :key="group.labelKey"
              class="corp-capability-group"
            >
              <div class="corp-capability-group-title">{{ $t(group.labelKey) }}</div>
              <ElCheckboxGroup v-model="selectedPolicy.capabilities">
                <ElCheckbox
                  v-for="capability in group.capabilities"
                  :key="capability"
                  :label="capability"
                >
                  {{ $t(corpCapabilityLabelKeys[capability]) }}
                </ElCheckbox>
              </ElCheckboxGroup>
            </div>
          </div>

          <ElFormItem
            :label="$t('system.basicConfig.srpRecommendationMultiplier')"
            class="corp-policy-multiplier"
          >
            <ElInputNumber
              v-model="selectedPolicy.multiplier"
              :precision="2"
              :step="0.1"
              :min="0"
              :max="1"
              controls-position="right"
            />
          </ElFormItem>
        </div>

        <ElButton
          type="primary"
          :loading="savingCorpPolicies"
          :disabled="!selectedPolicy"
          @click="handleSaveCorpPolicies"
        >
          {{ $t('system.basicConfig.saveCurrentCorporationPolicy') }}
        </ElButton>
      </div>
    </ElCard>
  </div>
</template>

<script setup lang="ts">
  import type {
    SystemAlliancePAPConfig,
    SystemAllowedCorporations,
    SystemConfigCorporationPolicy,
    SystemMumbleConfig,
    SystemSDEConfig
  } from '@/api/generated/client'
  import { useI18n } from 'vue-i18n'
  import {
    ElCard,
    ElForm,
    ElFormItem,
    ElInput,
    ElButton,
    ElMessage,
    ElMessageBox,
    ElAlert,
    ElSwitch,
    ElCheckboxGroup,
    ElCheckbox,
    ElInputNumber,
    ElSelect,
    ElOption,
    ElTag
  } from 'element-plus'
  import {
    getBasicConfig,
    updateDisplayLabels,
    getSDEConfig,
    updateSDEConfig,
    getSDEStatus,
    checkSDEVersion,
    triggerSDEUpdate,
    getAlliancePAPConfig,
    updateAlliancePAPConfig,
    getMumbleConfig,
    updateMumbleConfig,
    getAllowCorporations,
    updateAllowCorporations,
    getCorporationAccessPolicies,
    updateCorporationAccessPolicies
  } from '@/api/generated/client'
  import { unwrapContract } from '@/api/response'
  import { formatTime } from '@/utils/common'
  import { isHttpError } from '@/utils/http/error'
  import { useCorpCapability } from '@/hooks/core/useCorpCapability'
  import { useSysConfigStore } from '@/store/modules/sys-config'

  defineOptions({ name: 'BasicConfig' })

  const { t } = useI18n()
  const { hasCapability } = useCorpCapability()
  const canManageBasicConfig = computed(() => hasCapability('system.basic_config.manage'))
  const sysConfigStore = useSysConfigStore()
  const loadingDisplayLabels = ref(true)
  const displayLabelsLoadFailed = ref(false)
  const savingDisplayLabels = ref(false)
  const displayLabelsForm = reactive({ wallet_label: '', hall_label: '' })

  const loadDisplayLabels = async () => {
    loadingDisplayLabels.value = true
    try {
      const config = await unwrapContract(getBasicConfig())
      displayLabelsForm.wallet_label = config.wallet_label || ''
      displayLabelsForm.hall_label = config.hall_label || ''
      displayLabelsLoadFailed.value = false
    } catch {
      displayLabelsLoadFailed.value = true
      ElMessage.error(t('system.basicConfig.loadFailed'))
    } finally {
      loadingDisplayLabels.value = false
    }
  }

  const handleSaveDisplayLabels = async () => {
    if (
      !canManageBasicConfig.value ||
      loadingDisplayLabels.value ||
      displayLabelsLoadFailed.value ||
      savingDisplayLabels.value
    )
      return
    savingDisplayLabels.value = true
    try {
      await unwrapContract(updateDisplayLabels({ ...displayLabelsForm }))
      await sysConfigStore.refresh()
      ElMessage.success(t('system.basicConfig.saveSuccess'))
    } catch {
      /* API errors are shown by the shared client. */
    } finally {
      savingDisplayLabels.value = false
    }
  }
  const loadingSDEConfig = ref(false)
  const savingSDE = ref(false)
  const checkingSDE = ref(false)
  const updatingSDE = ref(false)
  const loadingAlliancePAP = ref(false)
  const savingAlliancePAP = ref(false)
  const loadingMumble = ref(false)
  const savingMumble = ref(false)
  const loadingAllowCorpsConfig = ref(true)
  const allowCorpsLoadFailed = ref(false)
  const savingAllowCorps = ref(false)
  const loadingCorpPolicies = ref(false)
  const savingCorpPolicies = ref(false)
  const corpCapabilityGroups: Array<{
    labelKey: string
    capabilities: Api.SysConfig.CorporationCapability[]
  }> = [
    {
      labelKey: 'system.basicConfig.corpCapabilityGroups.menus',
      capabilities: [
        'menu.dashboard',
        'menu.operation',
        'menu.role',
        'menu.newbro',
        'menu.fuxi_hall',
        'menu.ticket',
        'menu.shop',
        'menu.system',
        'menu.info',
        'menu.skill_planning',
        'menu.srp',
        'menu.welfare'
      ]
    },
    {
      labelKey: 'system.basicConfig.corpCapabilityGroups.srp',
      capabilities: ['srp.user', 'srp.manage']
    },
    {
      labelKey: 'system.basicConfig.corpCapabilityGroups.welfare',
      capabilities: ['welfare.user', 'welfare.approval', 'welfare.settings']
    },
    {
      labelKey: 'system.basicConfig.corpCapabilityGroups.management',
      capabilities: ['ticket.manage', 'shop.manage', 'system.manage']
    },
    {
      labelKey: 'system.basicConfig.corpCapabilityGroups.info',
      capabilities: [
        'info.wallet.read',
        'info.npc_kills.self',
        'info.npc_kills.corp',
        'info.skills.read',
        'info.assets.read',
        'info.contracts.read',
        'info.fittings.manage'
      ]
    },
    {
      labelKey: 'system.basicConfig.corpCapabilityGroups.dashboard',
      capabilities: [
        'dashboard.npc_kills.corp',
        'dashboard.corp_structures.read',
        'dashboard.corp_structures.manage'
      ]
    },
    {
      labelKey: 'system.basicConfig.corpCapabilityGroups.operation',
      capabilities: [
        'operation.fleet.read_self',
        'operation.fleet.manage',
        'operation.fleet.pap.manage'
      ]
    },
    {
      labelKey: 'system.basicConfig.corpCapabilityGroups.skillPlanning',
      capabilities: [
        'skill_planning.corp.read',
        'skill_planning.corp.manage',
        'skill_planning.personal.read',
        'skill_planning.personal.manage'
      ]
    },
    {
      labelKey: 'system.basicConfig.corpCapabilityGroups.shop',
      capabilities: [
        'shop.wallet.read',
        'wallet.user.enabled',
        'shop.order.create',
        'shop.order.read_self',
        'shop.admin.product.manage',
        'shop.admin.order.manage'
      ]
    },
    {
      labelKey: 'system.basicConfig.corpCapabilityGroups.ticket',
      capabilities: [
        'ticket.user.create',
        'ticket.user.reply',
        'ticket.admin.read',
        'ticket.admin.manage'
      ]
    },
    {
      labelKey: 'system.basicConfig.corpCapabilityGroups.system',
      capabilities: [
        'system.task.read',
        'system.task.run',
        'system.basic_config.read',
        'system.basic_config.manage',
        'system.wallet.read',
        'system.wallet.adjust',
        'system.audit.read',
        'system.audit.export',
        'system.tool_bookmark.read',
        'system.tool_bookmark.manage'
      ]
    },
    {
      labelKey: 'system.basicConfig.corpCapabilityGroups.newbroMentor',
      capabilities: [
        'newbro.user.actions',
        'newbro.admin.read',
        'newbro.admin.manage',
        'mentor.user.actions',
        'mentor.mentor.actions',
        'mentor.admin.manage'
      ]
    },
    {
      labelKey: 'system.basicConfig.corpCapabilityGroups.fuxiHall',
      capabilities: ['fuxi_hall.public.read', 'fuxi_hall.admin.manage']
    }
  ]
  const corpCapabilityOptions = corpCapabilityGroups.flatMap((group) => group.capabilities)
  const corpCapabilityLabelKeys: Record<Api.SysConfig.CorporationCapability, string> = {
    'menu.dashboard': 'system.basicConfig.corpCapabilities.menuDashboard',
    'menu.operation': 'system.basicConfig.corpCapabilities.menuOperation',
    'menu.role': 'system.basicConfig.corpCapabilities.menuRole',
    'menu.newbro': 'system.basicConfig.corpCapabilities.menuNewbro',
    'menu.fuxi_hall': 'system.basicConfig.corpCapabilities.menuFuxiHall',
    'menu.ticket': 'system.basicConfig.corpCapabilities.menuTicket',
    'menu.shop': 'system.basicConfig.corpCapabilities.menuShop',
    'menu.system': 'system.basicConfig.corpCapabilities.menuSystem',
    'menu.info': 'system.basicConfig.corpCapabilities.menuInfo',
    'menu.skill_planning': 'system.basicConfig.corpCapabilities.menuSkillPlanning',
    'menu.srp': 'system.basicConfig.corpCapabilities.menuSrp',
    'menu.welfare': 'system.basicConfig.corpCapabilities.menuWelfare',
    'srp.user': 'system.basicConfig.corpCapabilities.srpUser',
    'srp.manage': 'system.basicConfig.corpCapabilities.srpManage',
    'welfare.user': 'system.basicConfig.corpCapabilities.welfareUser',
    'welfare.approval': 'system.basicConfig.corpCapabilities.welfareApproval',
    'welfare.settings': 'system.basicConfig.corpCapabilities.welfareSettings',
    'ticket.manage': 'system.basicConfig.corpCapabilities.ticketManage',
    'shop.manage': 'system.basicConfig.corpCapabilities.shopManage',
    'system.manage': 'system.basicConfig.corpCapabilities.systemManage',
    'info.wallet.read': 'system.basicConfig.corpCapabilities.infoWalletRead',
    'info.npc_kills.self': 'system.basicConfig.corpCapabilities.infoNpcKillsSelf',
    'info.npc_kills.corp': 'system.basicConfig.corpCapabilities.infoNpcKillsCorp',
    'info.skills.read': 'system.basicConfig.corpCapabilities.infoSkillsRead',
    'info.assets.read': 'system.basicConfig.corpCapabilities.infoAssetsRead',
    'info.contracts.read': 'system.basicConfig.corpCapabilities.infoContractsRead',
    'info.fittings.manage': 'system.basicConfig.corpCapabilities.infoFittingsManage',
    'shop.wallet.read': 'system.basicConfig.corpCapabilities.shopWalletRead',
    'wallet.user.enabled': 'system.basicConfig.corpCapabilities.walletUserEnabled',
    'shop.order.create': 'system.basicConfig.corpCapabilities.shopOrderCreate',
    'shop.order.read_self': 'system.basicConfig.corpCapabilities.shopOrderReadSelf',
    'dashboard.npc_kills.corp': 'system.basicConfig.corpCapabilities.dashboardNpcKillsCorp',
    'dashboard.corp_structures.read':
      'system.basicConfig.corpCapabilities.dashboardCorpStructuresRead',
    'dashboard.corp_structures.manage':
      'system.basicConfig.corpCapabilities.dashboardCorpStructuresManage',
    'operation.fleet.read_self': 'system.basicConfig.corpCapabilities.operationFleetReadSelf',
    'operation.fleet.manage': 'system.basicConfig.corpCapabilities.operationFleetManage',
    'operation.fleet.pap.manage': 'system.basicConfig.corpCapabilities.operationFleetPapManage',
    'skill_planning.corp.read': 'system.basicConfig.corpCapabilities.skillPlanningCorpRead',
    'skill_planning.corp.manage': 'system.basicConfig.corpCapabilities.skillPlanningCorpManage',
    'skill_planning.personal.read': 'system.basicConfig.corpCapabilities.skillPlanningPersonalRead',
    'skill_planning.personal.manage':
      'system.basicConfig.corpCapabilities.skillPlanningPersonalManage',
    'newbro.user.actions': 'system.basicConfig.corpCapabilities.newbroUserActions',
    'newbro.admin.read': 'system.basicConfig.corpCapabilities.newbroAdminRead',
    'newbro.admin.manage': 'system.basicConfig.corpCapabilities.newbroAdminManage',
    'mentor.user.actions': 'system.basicConfig.corpCapabilities.mentorUserActions',
    'mentor.mentor.actions': 'system.basicConfig.corpCapabilities.mentorMentorActions',
    'mentor.admin.manage': 'system.basicConfig.corpCapabilities.mentorAdminManage',
    'system.task.read': 'system.basicConfig.corpCapabilities.systemTaskRead',
    'system.task.run': 'system.basicConfig.corpCapabilities.systemTaskRun',
    'system.basic_config.read': 'system.basicConfig.corpCapabilities.systemBasicConfigRead',
    'system.basic_config.manage': 'system.basicConfig.corpCapabilities.systemBasicConfigManage',
    'system.wallet.read': 'system.basicConfig.corpCapabilities.systemWalletRead',
    'system.wallet.adjust': 'system.basicConfig.corpCapabilities.systemWalletAdjust',
    'system.audit.read': 'system.basicConfig.corpCapabilities.systemAuditRead',
    'system.audit.export': 'system.basicConfig.corpCapabilities.systemAuditExport',
    'system.tool_bookmark.read': 'system.basicConfig.corpCapabilities.systemToolBookmarkRead',
    'system.tool_bookmark.manage': 'system.basicConfig.corpCapabilities.systemToolBookmarkManage',
    'ticket.user.create': 'system.basicConfig.corpCapabilities.ticketUserCreate',
    'ticket.user.reply': 'system.basicConfig.corpCapabilities.ticketUserReply',
    'ticket.admin.read': 'system.basicConfig.corpCapabilities.ticketAdminRead',
    'ticket.admin.manage': 'system.basicConfig.corpCapabilities.ticketAdminManage',
    'shop.admin.product.manage': 'system.basicConfig.corpCapabilities.shopAdminProductManage',
    'shop.admin.order.manage': 'system.basicConfig.corpCapabilities.shopAdminOrderManage',
    'fuxi_hall.public.read': 'system.basicConfig.corpCapabilities.fuxiHallPublicRead',
    'fuxi_hall.admin.manage': 'system.basicConfig.corpCapabilities.fuxiHallAdminManage'
  }

  const sdeForm = reactive<SystemSDEConfig>({
    api_key: '',
    proxy: '',
    download_url: ''
  })
  const alliancePAPForm = reactive<SystemAlliancePAPConfig>({ base_url: '', api_key: '' })
  const mumbleForm = reactive<SystemMumbleConfig>({
    service_token: '',
    server_url: '',
    revalidate_token: '',
    revalidate_timeout_ms: 1000,
    public_nodes: [],
    display_name_template: '{character_name}'
  })
  const addMumbleNode = () => {
    mumbleForm.public_nodes.push({ name: '', description: '', address: '', port: 0 })
  }
  const removeMumbleNode = (index: number) => {
    mumbleForm.public_nodes.splice(index, 1)
  }
  const sdeStatus = reactive<Api.SysConfig.SDEStatus>({
    current_version: '',
    latest_version: '',
    has_update: false,
    last_query_error: '',
    last_query_error_at: 0,
    last_query_error_source: '',
    last_check_at: 0,
    last_check_success: false,
    last_check_error: '',
    last_update_at: 0,
    last_update_success: false,
    last_update_error: '',
    is_updating: false,
    update_stage: ''
  })

  const allowCorpsForm = reactive<SystemAllowedCorporations>({
    allow_corporations: [],
    corporations: []
  })

  const allowCorpsInput = ref('')
  const corpPoliciesVersion = ref(1)
  const selectedCorporationId = ref<number>()
  const corpPolicyRows = ref<
    Array<{
      corporation_id: number
      full_access: boolean
      capabilities: Api.SysConfig.CorporationCapability[]
      multiplier: number
    }>
  >([])
  const enforcedCapabilitySet = ref<Set<string>>(new Set(corpCapabilityOptions))
  const legacyCapabilities = ref<Record<string, string[]>>({})
  const selectedLegacyCapabilities = computed(() => {
    if (!selectedCorporationId.value) return [] as string[]
    return legacyCapabilities.value[String(selectedCorporationId.value)] ?? []
  })
  const visibleCorpCapabilityGroups = computed(() =>
    corpCapabilityGroups
      .map((group) => ({
        labelKey: group.labelKey,
        capabilities: group.capabilities.filter((capability) =>
          enforcedCapabilitySet.value.has(capability as string)
        )
      }))
      .filter((group) => group.capabilities.length > 0)
  )
  const selectedPolicy = computed(() =>
    corpPolicyRows.value.find((row) => row.corporation_id === selectedCorporationId.value)
  )
  const sdeLastError = computed(() => {
    const entries = [
      {
        message: sdeStatus.last_query_error || '',
        at: sdeStatus.last_query_error_at || 0,
        source: sdeStatus.last_query_error_source || ''
      },
      {
        message: sdeStatus.last_update_error || '',
        at: sdeStatus.last_update_at || 0,
        source: ''
      },
      {
        message: sdeStatus.last_check_error || '',
        at: sdeStatus.last_check_at || 0,
        source: ''
      }
    ].filter((entry) => entry.message)

    if (entries.length === 0) {
      return ''
    }
    const latest = entries.reduce((prev, curr) => (curr.at > prev.at ? curr : prev))
    if (latest.source) {
      return `${latest.message} (${latest.source})`
    }
    return latest.message
  })
  const corporationNameMap = computed(() => {
    const map = new Map<number, string>()
    for (const corp of allowCorpsForm.corporations || []) {
      if (corp.corporation_name) {
        map.set(corp.corporation_id, corp.corporation_name)
      }
    }
    return map
  })

  const normalizeAllowCorporations = (corporations: number[]) => {
    const seen = new Set<number>()
    return corporations.filter((corporationID) => {
      if (seen.has(corporationID)) {
        return false
      }
      seen.add(corporationID)
      return true
    })
  }

  const parseCorporationId = (value: string) => {
    if (!/^\d+$/.test(value)) {
      throw new Error(t('system.basicConfig.invalidCorpId'))
    }

    const corporationId = Number.parseInt(value, 10)
    if (!Number.isSafeInteger(corporationId) || corporationId <= 0) {
      throw new Error(t('system.basicConfig.invalidCorpId'))
    }

    return corporationId
  }

  const formatCorporationDisplay = (corporationID: number) => {
    const corporationName = corporationNameMap.value.get(corporationID)
    if (!corporationName) {
      return String(corporationID)
    }
    return `${corporationName} (${corporationID})`
  }

  const loadSDEConfig = async () => {
    loadingSDEConfig.value = true
    try {
      const res = await unwrapContract(getSDEConfig())
      sdeForm.api_key = res.api_key
      sdeForm.proxy = res.proxy
      sdeForm.download_url = res.download_url
    } catch {
      /* empty */
    } finally {
      loadingSDEConfig.value = false
    }
  }

  const syncSDEStatus = (status: Api.SysConfig.SDEStatus) => {
    sdeStatus.current_version = status.current_version
    sdeStatus.latest_version = status.latest_version
    sdeStatus.has_update = status.has_update
    sdeStatus.last_query_error = status.last_query_error || ''
    sdeStatus.last_query_error_at = status.last_query_error_at || 0
    sdeStatus.last_query_error_source = status.last_query_error_source || ''
    sdeStatus.last_check_at = status.last_check_at
    sdeStatus.last_check_success = status.last_check_success
    sdeStatus.last_check_error = status.last_check_error
    sdeStatus.last_update_at = status.last_update_at
    sdeStatus.last_update_success = status.last_update_success
    sdeStatus.last_update_error = status.last_update_error
    sdeStatus.is_updating = status.is_updating
    sdeStatus.update_stage = status.update_stage
  }

  const loadSDEStatus = async () => {
    try {
      const status = await unwrapContract(getSDEStatus())
      syncSDEStatus(status)
    } catch {
      /* empty */
    }
  }

  const formatTimestamp = (unixSeconds: number) => {
    if (!unixSeconds) {
      return '-'
    }
    return formatTime(new Date(unixSeconds * 1000).toISOString())
  }

  const handleSaveSDE = async () => {
    savingSDE.value = true
    try {
      await unwrapContract(
        updateSDEConfig({
          api_key: sdeForm.api_key,
          proxy: sdeForm.proxy,
          download_url: sdeForm.download_url
        })
      )
      ElMessage.success(t('system.basicConfig.saveSuccess'))
    } catch {
      /* empty */
    } finally {
      savingSDE.value = false
    }
  }

  const handleCheckSDE = async () => {
    checkingSDE.value = true
    try {
      const status = await unwrapContract(checkSDEVersion())
      syncSDEStatus(status)
      ElMessage.success(t('system.basicConfig.sdeCheckSuccess'))
    } catch {
      /* empty */
    } finally {
      checkingSDE.value = false
    }
  }

  const handleUpdateSDE = async () => {
    updatingSDE.value = true
    const poller = setInterval(() => {
      void loadSDEStatus()
    }, 2000)
    try {
      const status = await unwrapContract(
        triggerSDEUpdate({ timeout: 10 * 60 * 1000, showErrorMessage: false })
      )
      syncSDEStatus(status)
      ElMessage.success(t('system.basicConfig.sdeUpdateSuccess'))
    } catch (error) {
      if (isHttpError(error)) {
        ElMessage.error(error.message)
      }
    } finally {
      clearInterval(poller)
      await loadSDEStatus()
      updatingSDE.value = false
    }
  }

  const loadAlliancePAPConfig = async () => {
    loadingAlliancePAP.value = true
    try {
      const config = await unwrapContract(getAlliancePAPConfig())
      alliancePAPForm.base_url = config.base_url
      alliancePAPForm.api_key = config.api_key
    } finally {
      loadingAlliancePAP.value = false
    }
  }

  const handleSaveAlliancePAP = async () => {
    savingAlliancePAP.value = true
    try {
      await unwrapContract(updateAlliancePAPConfig({ ...alliancePAPForm }))
      ElMessage.success(t('system.basicConfig.saveSuccess'))
    } finally {
      savingAlliancePAP.value = false
    }
  }

  const loadMumbleConfig = async () => {
    loadingMumble.value = true
    try {
      const loaded = await unwrapContract(getMumbleConfig())
      if (!Array.isArray(loaded.public_nodes)) loaded.public_nodes = []
      Object.assign(mumbleForm, loaded)
    } catch {
      ElMessage.error(t('system.basicConfig.loadFailed'))
    } finally {
      loadingMumble.value = false
    }
  }

  const handleSaveMumble = async () => {
    savingMumble.value = true
    try {
      await unwrapContract(updateMumbleConfig({ ...mumbleForm }))
      ElMessage.success(t('system.basicConfig.saveSuccess'))
    } catch {
      ElMessage.error(t('system.basicConfig.saveFailed'))
    } finally {
      savingMumble.value = false
    }
  }

  const loadAllowCorpsConfig = async () => {
    loadingAllowCorpsConfig.value = true
    try {
      const res = await unwrapContract(getAllowCorporations())
      const corporations = normalizeAllowCorporations(res.allow_corporations)
      allowCorpsForm.allow_corporations = corporations
      allowCorpsForm.corporations = Array.isArray(res.corporations)
        ? res.corporations
            .filter((corp) => Number.isSafeInteger(corp.corporation_id) && corp.corporation_id > 0)
            .map((corp) => ({
              corporation_id: corp.corporation_id,
              corporation_name: corp.corporation_name || ''
            }))
        : []
      allowCorpsInput.value = corporations.join('\n')
      allowCorpsLoadFailed.value = false
    } catch {
      allowCorpsLoadFailed.value = true
    } finally {
      loadingAllowCorpsConfig.value = false
    }
  }

  const handleSaveAllowCorps = async () => {
    if (loadingAllowCorpsConfig.value || savingAllowCorps.value) return

    savingAllowCorps.value = true
    try {
      const lines = allowCorpsInput.value
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '')
      const corps = normalizeAllowCorporations(lines.map(parseCorporationId))

      const replacing = allowCorpsLoadFailed.value
      if (replacing) {
        try {
          await ElMessageBox.confirm(
            t('system.basicConfig.allowCorporationsReplaceConfirm'),
            t('system.basicConfig.allowCorporationsReplace'),
            {
              type: 'warning',
              confirmButtonText: t('system.basicConfig.allowCorporationsReplace'),
              cancelButtonText: t('common.cancel'),
              closeOnClickModal: false
            }
          )
        } catch {
          return
        }
      }

      await unwrapContract(updateAllowCorporations({ allow_corporations: corps }))
      allowCorpsForm.allow_corporations = corps
      allowCorpsInput.value = corps.join('\n')
      await loadAllowCorpsConfig()
      if (replacing && !allowCorpsLoadFailed.value) {
        await loadCorpPolicies()
      }
      ElMessage.success(t('system.basicConfig.saveSuccess'))
    } catch (error) {
      ElMessage.error(
        error instanceof Error && error.message
          ? error.message
          : t('system.basicConfig.invalidCorpId')
      )
    } finally {
      savingAllowCorps.value = false
    }
  }

  const clampMultiplier = (value: number) => {
    if (!Number.isFinite(value)) return 1
    if (value < 0 || value > 1) return NaN
    return value
  }

  const normalizePolicyCapabilities = (
    capabilities: unknown
  ): Api.SysConfig.CorporationCapability[] => {
    if (!Array.isArray(capabilities)) {
      return []
    }
    return capabilities.filter((capability) =>
      enforcedCapabilitySet.value.has(capability as string)
    ) as Api.SysConfig.CorporationCapability[]
  }

  const normalizePolicyRules = (
    rules: unknown,
    policyRow: {
      multiplier: number
    }
  ) => {
    const normalizedRules: Record<string, string | number | boolean> = {}
    if (rules && typeof rules === 'object') {
      for (const [key, value] of Object.entries(rules as Record<string, unknown>)) {
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
          normalizedRules[key] = value
        }
      }
    }

    const normalizedMultiplier = clampMultiplier(policyRow.multiplier)
    normalizedRules['srp.recommendation_multiplier'] = Number.isNaN(normalizedMultiplier)
      ? 1
      : normalizedMultiplier
    return normalizedRules
  }

  const loadCorpPolicies = async () => {
    loadingCorpPolicies.value = true
    try {
      const res = await unwrapContract(getCorporationAccessPolicies())
      corpPoliciesVersion.value = res.version || 1
      enforcedCapabilitySet.value = new Set(
        (res.enforced_capabilities ?? []).length ? res.enforced_capabilities : corpCapabilityOptions
      )
      legacyCapabilities.value = { ...(res.legacy_capabilities ?? {}) }
      const policyMap = new Map(
        (res.policies || []).map((policy) => [
          policy.corporation_id,
          {
            full_access: !!policy.full_access,
            capabilities: Array.isArray(policy.capabilities) ? policy.capabilities : [],
            rules: policy.rules ?? {}
          }
        ])
      )
      corpPolicyRows.value = allowCorpsForm.allow_corporations.map((corporationID) => {
        const policy = policyMap.get(corporationID)
        const rawMultiplier = policy?.rules?.['srp.recommendation_multiplier']
        const multiplier =
          typeof rawMultiplier === 'number' && Number.isFinite(rawMultiplier) ? rawMultiplier : 1
        return {
          corporation_id: corporationID,
          full_access: policy?.full_access ?? false,
          capabilities: (policy?.capabilities ?? []).filter((capability) =>
            enforcedCapabilitySet.value.has(capability as string)
          ) as Api.SysConfig.CorporationCapability[],
          multiplier: clampMultiplier(multiplier) || 1
        }
      })
      if (
        !selectedCorporationId.value ||
        !allowCorpsForm.allow_corporations.includes(selectedCorporationId.value)
      ) {
        selectedCorporationId.value = allowCorpsForm.allow_corporations[0]
      }
    } catch {
      /* empty */
    } finally {
      loadingCorpPolicies.value = false
    }
  }

  const handleSaveCorpPolicies = async () => {
    if (!selectedPolicy.value) {
      return
    }

    if (Number.isNaN(clampMultiplier(selectedPolicy.value.multiplier))) {
      ElMessage.error(t('system.basicConfig.invalidMultiplier'))
      return
    }

    savingCorpPolicies.value = true
    try {
      const latestPoliciesConfig = await unwrapContract(getCorporationAccessPolicies())
      const mergedPolicyMap = new Map<number, SystemConfigCorporationPolicy>()

      for (const policy of latestPoliciesConfig.policies || []) {
        if (!Number.isSafeInteger(policy.corporation_id) || policy.corporation_id <= 0) {
          continue
        }
        const rawMultiplier = policy.rules?.['srp.recommendation_multiplier']
        const multiplier =
          typeof rawMultiplier === 'number' && Number.isFinite(rawMultiplier) ? rawMultiplier : 1

        mergedPolicyMap.set(policy.corporation_id, {
          corporation_id: policy.corporation_id,
          full_access: !!policy.full_access,
          capabilities: normalizePolicyCapabilities(policy.capabilities),
          rules: normalizePolicyRules(policy.rules, {
            multiplier
          })
        })
      }

      mergedPolicyMap.set(selectedPolicy.value.corporation_id, {
        corporation_id: selectedPolicy.value.corporation_id,
        full_access: selectedPolicy.value.full_access,
        capabilities: normalizePolicyCapabilities(selectedPolicy.value.capabilities),
        rules: normalizePolicyRules(undefined, selectedPolicy.value)
      })

      await unwrapContract(
        updateCorporationAccessPolicies({
          version: latestPoliciesConfig.version || corpPoliciesVersion.value,
          default_mode: latestPoliciesConfig.default_mode === 'allow' ? 'allow' : 'deny',
          policies: Array.from(mergedPolicyMap.values()).sort(
            (left, right) => left.corporation_id - right.corporation_id
          )
        })
      )
      ElMessage.success(t('system.basicConfig.saveSuccess'))
      await loadCorpPolicies()
    } catch {
      /* empty */
    } finally {
      savingCorpPolicies.value = false
    }
  }

  onMounted(() => {
    loadDisplayLabels()
    loadAllowCorpsConfig().then(() => {
      if (!allowCorpsLoadFailed.value) return loadCorpPolicies()
    })
    loadSDEConfig()
    loadSDEStatus()
    loadAlliancePAPConfig()
    loadMumbleConfig()
  })
</script>

<style scoped>
  .section-title {
    font-size: 15px;
    font-weight: 600;
    margin: 0;
  }

  .form-hint {
    font-size: 12px;
    color: var(--el-text-color-secondary);
    margin-top: 4px;
  }

  .saved-corporations-block {
    margin-top: 10px;
  }

  .saved-corporations-title {
    font-size: 12px;
    color: var(--el-text-color-secondary);
    margin-bottom: 6px;
  }

  .saved-corporations-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .sde-status-alert {
    margin-bottom: 12px;
  }

  .sde-status-grid {
    display: grid;
    gap: 8px 12px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    margin-bottom: 16px;
  }

  .sde-status-item {
    display: flex;
    gap: 8px;
    font-size: 13px;
  }

  .sde-status-item--full {
    grid-column: 1 / -1;
  }

  .sde-status-label {
    color: var(--el-text-color-secondary);
  }

  .sde-status-value {
    color: var(--el-text-color-primary);
    word-break: break-all;
  }

  .sde-status-value--error {
    color: var(--el-color-danger);
  }

  .corp-policy-row {
    border: 1px solid var(--el-border-color);
    border-radius: 8px;
    padding: 12px;
    margin: 12px 0;
  }

  .corp-policy-selector {
    margin-top: 12px;
    margin-bottom: 12px;
  }

  .corp-policy-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 10px;
    font-size: 13px;
  }

  .corp-capability-groups {
    display: grid;
    gap: 10px;
  }

  .corp-capability-group {
    border-top: 1px dashed var(--el-border-color);
    padding-top: 8px;
  }

  .corp-capability-group-title {
    color: var(--el-text-color-secondary);
    font-size: 12px;
    margin-bottom: 4px;
  }

  .corp-policy-multiplier {
    margin-top: 12px;
    margin-bottom: 0;
  }
</style>
