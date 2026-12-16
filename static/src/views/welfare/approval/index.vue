<!-- 福利审批页面 -->
<template>
  <div class="welfare-approval-page">
    <ElTooltip
      v-model:visible="tooltipVisible"
      virtual-triggering
      :virtual-ref="hoveredRowEl ?? undefined"
      :content="hoveredDescription"
      placement="top"
      effect="dark"
      :teleported="true"
    />
    <ElCard class="art-table-card" shadow="never">
      <ElTabs v-model="activeTab" @tab-change="handleTabChange">
        <!-- 待发放 -->
        <ElTabPane :label="t('welfareApproval.pendingTab')" name="pending">
          <ArtTableHeader
            v-model:columns="pendingColumnChecks"
            :loading="pendingLoading"
            @refresh="loadPending"
          >
            <template #left>
              <span />
            </template>
          </ArtTableHeader>
          <ArtTable
            :loading="pendingLoading"
            :data="pendingData"
            :columns="pendingColumns"
            :pagination="pendingPagination"
            visual-variant="ledger"
            @pagination:size-change="pendingHandleSizeChange"
            @pagination:current-change="pendingHandleCurrentChange"
            @cell-mouse-enter="handleCellMouseEnter"
            @cell-mouse-leave="handleCellMouseLeave"
          />
        </ElTabPane>

        <!-- 历史记录 -->
        <ElTabPane :label="t('welfareApproval.historyTab')" name="history">
          <ArtTableHeader
            v-model:columns="historyColumnChecks"
            :loading="historyLoading"
            @refresh="loadHistory"
          >
            <template #left>
              <div class="flex items-center gap-3 flex-wrap">
                <ElInput
                  v-model="historyKeyword"
                  :placeholder="t('welfareApproval.historyKeywordPlaceholder')"
                  clearable
                  style="width: 240px"
                  @clear="handleHistorySearch"
                  @keyup="handleHistorySearchKeyup"
                />
                <ElButton type="primary" @click="handleHistorySearch">
                  {{ t('welfareApproval.searchBtn') }}
                </ElButton>
                <ElButton @click="handleHistoryReset">{{ t('common.reset') }}</ElButton>
              </div>
            </template>
          </ArtTableHeader>
          <ArtTable
            :loading="historyLoading"
            :data="historyData"
            :columns="historyColumns"
            :pagination="historyPagination"
            visual-variant="ledger"
            @pagination:size-change="historyHandleSizeChange"
            @pagination:current-change="historyHandleCurrentChange"
            @cell-mouse-enter="handleCellMouseEnter"
            @cell-mouse-leave="handleCellMouseLeave"
          />
        </ElTabPane>
      </ElTabs>
    </ElCard>
  </div>
</template>

<script setup lang="ts">
  import type {
    WelfareAdminApplication,
    WelfareAdminApplicationListInput
  } from '@/api/generated/client'
  import { ElTag, ElButton, ElInput, ElMessage, ElMessageBox, ElImage } from 'element-plus'
  import { useI18n } from 'vue-i18n'
  import { operationSalaryMessage } from '@/utils/operation-salary'
  import { formatTime } from '@utils/common'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import ArtCopyButton from '@/components/core/forms/art-copy-button/index.vue'
  import { useEnterSearch } from '@/hooks/core/useEnterSearch'
  import { useTable } from '@/hooks/core/useTable'
  import {
    adminDeleteWelfareApplication,
    adminListWelfareApplications,
    adminReviewWelfareApplication
  } from '@/api/generated/client'
  import { unwrapContract } from '@/api/response'
  import { formatWelfareHistoryReviewerName } from '../reviewerName'
  import { useUserStore } from '@/store/modules/user'
  import { showMailAttemptMessage } from '@/utils/mailAttempt'

  defineOptions({ name: 'WelfareApproval' })
  const { t } = useI18n()
  const { createEnterSearchHandler } = useEnterSearch()

  const userStore = useUserStore()
  const canDelete = computed(() => {
    const roles = userStore.getUserInfo?.roles ?? []
    return roles.some((role) => ['super_admin', 'admin'].includes(role))
  })

  // ─── Tab state ───
  const activeTab = ref('pending')
  const historyKeyword = ref('')

  type AppRow = WelfareAdminApplication

  const STATUS_CONFIG = computed(
    () =>
      ({
        requested: { label: t('welfareApproval.statusRequested'), type: 'warning' },
        delivered: { label: t('welfareApproval.statusDelivered'), type: 'success' },
        rejected: { label: t('welfareApproval.statusRejected'), type: 'danger' }
      }) as Record<string, { label: string; type: string }>
  )

  // ─── Row description tooltip ───
  const tooltipVisible = ref(false)
  const hoveredRowEl = shallowRef<HTMLElement | null>(null)
  const hoveredDescription = ref('')
  const ROW_DESCRIPTION_TOOLTIP_HIDE_DELAY_MS = 800
  let leaveTimer: ReturnType<typeof setTimeout> | null = null

  function handleCellMouseEnter(row: AppRow, _col: unknown, cell: HTMLElement) {
    if (leaveTimer) {
      clearTimeout(leaveTimer)
      leaveTimer = null
    }
    const desc = row.welfare_description?.trim()
    if (!desc) {
      tooltipVisible.value = false
      return
    }
    hoveredRowEl.value = cell.closest('tr') ?? cell
    hoveredDescription.value = desc
    tooltipVisible.value = true
  }

  function handleCellMouseLeave() {
    leaveTimer = setTimeout(() => {
      tooltipVisible.value = false
      leaveTimer = null
    }, ROW_DESCRIPTION_TOOLTIP_HIDE_DELAY_MS)
  }

  // ─── Shared column builders ───
  const buildBaseColumns = ({ includeEvidenceImage }: { includeEvidenceImage: boolean }) => {
    const columns = [
      {
        prop: 'applicant_nickname',
        label: t('welfareApproval.applicantNickname'),
        width: 130,
        showOverflowTooltip: true,
        formatter: (row: AppRow) =>
          h(
            'span',
            { class: row.applicant_nickname ? '' : 'text-gray-400' },
            row.applicant_nickname || '-'
          )
      },
      {
        prop: 'character_name',
        label: t('welfareApproval.characterName'),
        width: 240,
        formatter: (row: AppRow) =>
          h('div', { class: 'flex items-center gap-1' }, [
            h('span', {}, row.character_name),
            h(ArtCopyButton, { text: row.character_name })
          ])
      },
      {
        prop: 'contact',
        label: t('welfareApproval.contact'),
        width: 140,
        showOverflowTooltip: true,
        formatter: (row: AppRow) => {
          if (row.qq) return `${t('characters.profile.qq')}: ${row.qq}`
          if (row.discord_id) return `${t('characters.profile.discordId')}: ${row.discord_id}`
          return '-'
        }
      },
      {
        prop: 'welfare_name',
        label: t('welfareApproval.welfareName'),
        width: 160,
        showOverflowTooltip: true
      },
      {
        prop: 'reviewer_name',
        label: t('welfareApproval.reviewerName'),
        width: 130,
        showOverflowTooltip: true,
        formatter: (row: AppRow) =>
          h(
            'span',
            {
              class:
                row.reviewer_name ||
                (row.reviewed_by === 0 && row.status === 'delivered' && row.reviewed_at)
                  ? ''
                  : 'text-gray-400'
            },
            formatWelfareHistoryReviewerName({
              reviewerName: row.reviewer_name,
              reviewedBy: row.reviewed_by,
              status: row.status,
              reviewedAt: row.reviewed_at,
              systemLabel: t('welfareApproval.systemReviewer')
            })
          )
      },
      {
        prop: 'created_at',
        label: t('welfareApproval.requestedAt'),
        width: 170,
        formatter: (row: AppRow) => formatTime(row.created_at)
      },
      {
        prop: 'reviewed_at',
        label: t('welfareApproval.processedAt'),
        width: 170,
        formatter: (row: AppRow) => (row.reviewed_at ? formatTime(row.reviewed_at) : '-')
      }
    ]
    if (includeEvidenceImage) {
      columns.push({
        prop: 'evidence_image',
        label: t('welfareApproval.evidenceImage'),
        width: 100,
        formatter: (row: AppRow) => {
          if (!row.evidence_image) return h('span', { class: 'text-gray-400' }, '-')
          return h(ElImage, {
            src: row.evidence_image,
            previewSrcList: [row.evidence_image],
            previewTeleported: true,
            fit: 'contain',
            style: 'height:40px;max-width:80px;object-fit:contain;cursor:pointer',
            class: 'rounded border'
          })
        }
      })
    }
    return columns
  }

  // ─── Pending tab ───
  const {
    columns: pendingColumns,
    columnChecks: pendingColumnChecks,
    data: pendingData,
    loading: pendingLoading,
    pagination: pendingPagination,
    handleSizeChange: pendingHandleSizeChange,
    handleCurrentChange: pendingHandleCurrentChange,
    getData: loadPending
  } = useTable({
    core: {
      apiFn: (data?: WelfareAdminApplicationListInput) =>
        unwrapContract(adminListWelfareApplications(data ?? { current: 1, size: 50 })),
      apiParams: { current: 1, size: 200, status: 'requested' },
      columnsFactory: () => [
        ...buildBaseColumns({ includeEvidenceImage: true }).filter(
          (c) => c.prop !== 'reviewer_name'
        ),
        {
          prop: 'actions',
          label: '',
          width: 160,
          fixed: 'right' as const,
          formatter: (row: AppRow) =>
            h('div', { class: 'flex items-center gap-1' }, [
              h(ArtButtonTable, {
                target: row.character_name,
                label: t('welfareApproval.deliverBtn'),
                elType: 'success',
                onClick: () => handleDeliver(row)
              }),
              h(ArtButtonTable, {
                target: row.character_name,
                label: t('welfareApproval.rejectBtn'),
                elType: 'danger',
                onClick: () => handleReject(row)
              })
            ])
        }
      ]
    }
  })

  // ─── History tab ───
  const historyLoaded = ref(false)
  const {
    columns: historyColumns,
    columnChecks: historyColumnChecks,
    data: historyData,
    loading: historyLoading,
    pagination: historyPagination,
    handleSizeChange: historyHandleSizeChange,
    handleCurrentChange: historyHandleCurrentChange,
    getData: loadHistory,
    searchParams: historySearchParams
  } = useTable({
    core: {
      apiFn: (data?: WelfareAdminApplicationListInput) =>
        unwrapContract(adminListWelfareApplications(data ?? { current: 1, size: 50 })),
      apiParams: { current: 1, size: 200, status: 'delivered,rejected' },
      immediate: false,
      columnsFactory: () => [
        ...buildBaseColumns({ includeEvidenceImage: false }),
        {
          prop: 'status',
          label: t('common.status'),
          width: 110,
          formatter: (row: AppRow) => {
            const cfg = STATUS_CONFIG.value[row.status] ?? { label: row.status, type: 'info' }
            return h(
              ElTag,
              { type: cfg.type as any, size: 'small', effect: 'plain' },
              () => cfg.label
            )
          }
        },
        ...(canDelete.value
          ? [
              {
                prop: 'actions',
                label: '',
                width: 80,
                fixed: 'right' as const,
                formatter: (row: AppRow) =>
                  h(ArtButtonTable, {
                    target: row.character_name,
                    type: 'delete',
                    onClick: () => handleDeleteHistory(row)
                  })
              }
            ]
          : [])
      ]
    }
  })

  const handleHistorySearch = () => {
    Object.assign(historySearchParams, {
      current: 1,
      keyword: historyKeyword.value.trim() || undefined
    })
    loadHistory()
  }
  const handleHistorySearchKeyup = createEnterSearchHandler(handleHistorySearch)

  const handleHistoryReset = () => {
    historyKeyword.value = ''
    Object.assign(historySearchParams, {
      current: 1,
      keyword: undefined
    })
    loadHistory()
  }

  // ─── Actions ───
  const actionLoading = ref(false)

  function autoRejectMessage(reason?: Api.Welfare.WelfareEligibilityReason) {
    const detail = reason
      ? t(`welfareApproval.eligibilityReasons.${reason}`)
      : t('welfareApproval.eligibilityReasons.unknown')
    return t('welfareApproval.autoRejected', { reason: detail })
  }

  async function handleDeliver(row: AppRow) {
    if (actionLoading.value) return
    actionLoading.value = true
    try {
      const salary = await operationSalaryMessage('welfare_delivery', 1, t)
      await ElMessageBox.confirm(
        `${t('welfareApproval.deliverConfirm', { name: row.character_name })}\n\n${salary}`,
        { type: 'info' }
      )
    } catch {
      actionLoading.value = false
      return
    }
    try {
      const result = await unwrapContract(
        adminReviewWelfareApplication({ id: row.id, action: 'deliver' })
      )
      if (result.outcome === 'auto_rejected') {
        ElMessage.warning(autoRejectMessage(result.eligibility_reason))
      } else {
        ElMessage.success(t('welfareApproval.deliverSuccess'))
        showMailAttemptMessage(result, t)
      }
      await Promise.all([loadPending(), loadHistory()])
    } catch {
      /* handled by interceptor */
    } finally {
      actionLoading.value = false
    }
  }

  async function handleReject(row: AppRow) {
    try {
      await ElMessageBox.confirm(
        t('welfareApproval.rejectConfirm', { name: `${row.character_name} #${row.id}` }),
        t('common.rejectRequest'),
        {
          confirmButtonText: t('common.rejectRequest'),
          cancelButtonText: t('common.cancel'),
          type: 'warning'
        }
      )
    } catch {
      return
    }

    actionLoading.value = true
    try {
      await unwrapContract(adminReviewWelfareApplication({ id: row.id, action: 'reject' }))
      ElMessage.success(t('welfareApproval.rejectSuccess'))
      await Promise.all([loadPending(), loadHistory()])
    } catch {
      /* handled by interceptor */
    } finally {
      actionLoading.value = false
    }
  }

  async function handleDeleteHistory(row: AppRow) {
    try {
      await ElMessageBox.confirm(
        t('welfareApproval.deleteHistoryConfirm', { name: `${row.character_name} #${row.id}` }),
        t('common.deleteRequest'),
        {
          type: 'error',
          confirmButtonText: t('common.deleteRequest'),
          cancelButtonText: t('common.cancel'),
          confirmButtonClass: 'el-button--danger'
        }
      )
    } catch {
      return
    }
    try {
      await unwrapContract(adminDeleteWelfareApplication({ id: row.id }))
      ElMessage.success(t('welfareApproval.deleteHistorySuccess'))
      loadHistory()
    } catch {
      /* handled by interceptor */
    }
  }

  // ─── Tab switch ───
  function handleTabChange(tab: string | number) {
    if (tab === 'history' && !historyLoaded.value) {
      historyLoaded.value = true
      loadHistory()
    }
  }
</script>

<style scoped lang="scss">
  .welfare-approval-page {
    :deep(.el-card__body) {
      display: flex;
      flex-direction: column;
      min-height: 0;
    }

    :deep(.el-tabs) {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-height: 0;
    }

    :deep(.el-tabs__content) {
      flex: 1;
      min-height: 0;
    }

    :deep(.el-tab-pane) {
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
  }
</style>
