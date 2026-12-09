<template>
  <div class="ledger-page">
    <ElCard shadow="never">
      <template #header
        ><div class="ledger-toolbar"
          ><div
            ><h2>{{ t('corporationLedger.title') }}</h2
            ><p class="text-sm text-secondary">{{ t('corporationLedger.description') }}</p></div
          ><div
            ><ElButton :disabled="summaryLoading || saving" @click="refresh">{{
              t('corporationLedger.refresh')
            }}</ElButton
            ><ElButton type="primary" :disabled="saving" @click="open('debt')">{{
              t('corporationLedger.newDebt')
            }}</ElButton></div
          ></div
        ></template
      >
      <ElAlert v-if="summaryError" :title="t(summaryError)" type="error" :closable="false" />
      <div class="ledger-totals"
        ><div v-for="key in totalKeys" :key="key"
          ><p class="text-sm text-secondary">{{
            t(`corporationLedger.global${key[0].toUpperCase() + key.slice(1)}`)
          }}</p
          ><strong>{{
            summaryLoading || !summary ? '—' : formatIskPlain(summary.totals[key])
          }}</strong>
          <span>{{ t('corporationLedger.currency') }}</span></div
        ></div
      >
    </ElCard>
    <ElCard shadow="never"
      ><template #header>{{ t('corporationLedger.managers') }}</template
      ><ArtTable
        visual-variant="ledger"
        :data="summary?.managers ?? []"
        :columns="managerColumns"
        :loading="summaryLoading"
        row-key="user_id"
    /></ElCard>
    <ElCard shadow="never" class="art-table-card">
      <template #header
        ><div class="ledger-toolbar"
          ><h3>{{ t('corporationLedger.debts') }}</h3
          ><ElSelect
            v-model="selectedUser"
            clearable
            :placeholder="t('corporationLedger.allManagers')"
            :aria-label="t('corporationLedger.filter')"
            style="width: 220px"
            @change="filterManager"
            ><ElOption
              v-for="manager in summary?.managers ?? []"
              :key="manager.user_id"
              :value="manager.user_id"
              :label="displayName(manager.manager_name, manager.user_id)" /></ElSelect></div
      ></template>
      <ElAlert v-if="tableError" :title="t(tableError)" type="error" :closable="false" />
      <ArtTable
        visual-variant="ledger"
        :columns="columns"
        :data="data"
        :loading="loading"
        :pagination="pagination"
        row-key="id"
        @pagination:current-change="handleCurrentChange"
        @pagination:size-change="handleSizeChange"
      />
    </ElCard>
    <ElDialog
      v-model="detailVisible"
      :title="t('corporationLedger.details')"
      width="min(1150px, 95vw)"
      destroy-on-close
    >
      <p v-if="detailLoading" role="status">{{ t('corporationLedger.loading') }}</p
      ><ElAlert v-else-if="detailError" :title="t(detailError)" type="error" :closable="false" />
      <div v-else-if="detail" class="ledger-detail">
        <p class="ledger-reason"
          >{{ displayName(detail.debt.manager_name, detail.debt.user_id) }} ·
          {{ detail.debt.reason }}</p
        >
        <p
          >{{ t('corporationLedger.operator') }}:
          {{ displayName(detail.debt.operator_name, detail.debt.operator_id) }} ·
          {{ formatTime(detail.debt.created_at) }}</p
        >
        <p
          >{{ t('corporationLedger.outstanding') }}:
          <strong>{{ formatIskPlain(detail.debt.outstanding) }}</strong>
          {{ t('corporationLedger.currency') }}</p
        >
        <ElAlert
          v-if="detail.debt.reversed_at"
          :title="`${t('corporationLedger.reversed')}: ${detail.debt.reversal_reason} · ${displayName(detail.debt.reversed_by_name, detail.debt.reversed_by)} · ${formatTime(detail.debt.reversed_at)}`"
          type="warning"
          :closable="false"
        />
        <div v-else
          ><ElButton
            type="primary"
            :disabled="saving || detail.debt.outstanding <= 0"
            @click="open('repayment', detail.debt.id)"
            >{{ t('corporationLedger.repay') }}</ElButton
          ><ElButton
            :disabled="saving || detail.debt.repaid > 0"
            @click="open('reverseDebt', detail.debt.id)"
            >{{ t('corporationLedger.reverse') }}</ElButton
          ></div
        >
        <h3>{{ t('corporationLedger.repayments') }}</h3
        ><ArtTable
          visual-variant="ledger"
          :columns="historyColumns"
          :data="detail.list"
          row-key="id"
          :pagination="{ current: detailPage, size: 200, total: detail.total }"
          @pagination:current-change="changeDetailPage"
        />
      </div>
    </ElDialog>
    <ElDialog
      :model-value="!!form"
      :title="
        t(
          reversing
            ? 'corporationLedger.reverse'
            : form?.mode === 'debt'
              ? 'corporationLedger.newDebt'
              : 'corporationLedger.repay'
        )
      "
      width="min(520px, 95vw)"
      append-to-body
      :close-on-click-modal="!saving"
      :close-on-press-escape="!saving"
      :show-close="!saving"
      @update:model-value="closeForm"
    >
      <ElForm v-if="form" label-position="top" :disabled="saving" @submit.prevent="submit">
        <ElFormItem v-if="form.mode === 'debt'" :label="t('corporationLedger.manager')"
          ><div class="ledger-field"
            ><ElSelect
              v-model="form.user"
              filterable
              remote
              :remote-method="searchUsers"
              :loading="usersLoading"
              :placeholder="t('corporationLedger.chooseManager')"
              :aria-label="t('corporationLedger.manager')"
              ><ElOption
                v-for="user in users"
                :key="user.id"
                :value="user.id"
                :label="`${user.nickname || user.characters.find((character) => character.character_id === user.primary_character_id)?.character_name || '#' + user.id} (#${user.id})`" /></ElSelect
            ><small>{{ t('corporationLedger.searchHint') }}</small
            ><p v-if="usersError" role="alert" class="text-danger">{{ t(usersError) }}</p></div
          ></ElFormItem
        >
        <template v-if="!reversing"
          ><ElFormItem :label="t('corporationLedger.amount')"
            ><ElInputNumber
              v-model="form.amount"
              :aria-label="t('corporationLedger.amount')"
              :min="0.01"
              :step="0.01"
              :max="1000000000000"
              :precision="2"
              :controls="false"
              class="ledger-number" /></ElFormItem
          ><ElFormItem :label="t('corporationLedger.date')"
            ><ElDatePicker
              v-model="form.date"
              type="date"
              value-format="YYYY-MM-DD"
              :clearable="false"
              :aria-label="t('corporationLedger.date')" /></ElFormItem
        ></template>
        <ElFormItem
          :label="t(reversing ? 'corporationLedger.reversalReason' : 'corporationLedger.reason')"
          ><ElInput
            v-model="form.reason"
            type="textarea"
            :rows="3"
            maxlength="500"
            show-word-limit
            :aria-label="
              t(reversing ? 'corporationLedger.reversalReason' : 'corporationLedger.reason')
            "
        /></ElFormItem>
        <p v-if="reversing" class="text-sm text-secondary">{{
          t('corporationLedger.reversalHint')
        }}</p
        ><ElAlert
          v-if="formError"
          :title="t(formError)"
          type="error"
          :closable="false"
          class="mb-4"
        />
        <div class="ledger-form-actions"
          ><ElButton :disabled="saving" @click="closeForm(false)">{{
            t('corporationLedger.cancel')
          }}</ElButton
          ><ElButton
            native-type="submit"
            type="primary"
            :loading="saving"
            :disabled="saving || (form.mode === 'debt' && !form.user)"
            >{{ t('corporationLedger.save') }}</ElButton
          ></div
        >
      </ElForm>
    </ElDialog>
  </div>
</template>
<script setup lang="ts">
  import { computed, h, onMounted, ref } from 'vue'
  import { useI18n } from 'vue-i18n'
  import { ElButton, ElMessage } from 'element-plus'
  import {
    createCorporationDebt,
    createCorporationRepayment,
    getCorporationDebt,
    getCorporationLedgerSummary,
    listCorporationDebts,
    listSystemUsers,
    reverseCorporationDebt,
    reverseCorporationRepayment,
    type CorporationDebt,
    type CorporationDebtDetail,
    type CorporationLedgerRecord,
    type CorporationLedgerSummary,
    type SystemUserListItem
  } from '@/api/generated/client'
  import { unwrapContract } from '@/api/response'
  import { useTable } from '@/hooks/core/useTable'
  import { formatIskPlain, formatTime } from '@/utils/common'
  import type { ColumnOption } from '@/types/component'

  defineOptions({ name: 'SystemCorporationLedger' })
  type Mode = 'debt' | 'repayment' | 'reverseDebt' | 'reverseRepayment'
  interface FormState {
    mode: Mode
    id: number
    user?: number
    amount?: number
    reason: string
    date: string
    requestId: string
  }
  const { t } = useI18n()
  const options = { showErrorMessage: false }
  const totalKeys = ['debt', 'repaid', 'outstanding'] as const
  const summary = ref<CorporationLedgerSummary>()
  const summaryLoading = ref(false)
  const summaryError = ref('')
  const selectedUser = ref<number>()
  const tableError = ref('')
  const detailVisible = ref(false)
  const detail = ref<CorporationDebtDetail>()
  const detailId = ref(0)
  const detailPage = ref(1)
  const detailLoading = ref(false)
  const detailError = ref('')
  const form = ref<FormState>()
  const formError = ref('')
  const saving = ref(false)
  const users = ref<SystemUserListItem[]>([])
  const usersLoading = ref(false)
  const usersError = ref('')
  const reversing = computed(
    () => form.value?.mode === 'reverseDebt' || form.value?.mode === 'reverseRepayment'
  )
  const displayName = (name: string, id: number) => name || `#${id}`
  const errorKey = (error: unknown) =>
    error instanceof Error && error.message.startsWith('corporationLedger.errors.')
      ? error.message
      : 'corporationLedger.errors.failed'
  const status = (row: CorporationLedgerRecord) =>
    t(row.reversed_at ? 'corporationLedger.reversed' : 'corporationLedger.active')
  const wrapReason = (reason: string) =>
    h('span', { style: 'white-space:pre-wrap;overflow-wrap:anywhere' }, reason)
  const debtColumns = (): ColumnOption<CorporationDebt>[] => [
    { prop: 'business_date', label: t('corporationLedger.date'), width: 115 },
    {
      prop: 'manager_name',
      label: t('corporationLedger.manager'),
      minWidth: 130,
      formatter: (row) => displayName(row.manager_name, row.user_id)
    },
    ...(['amount', 'repaid', 'outstanding'] as const).map(
      (key): ColumnOption<CorporationDebt> => ({
        prop: key,
        label: t(`corporationLedger.${key}`),
        minWidth: 170,
        formatter: (row) => formatIskPlain(row[key])
      })
    ),
    {
      prop: 'reason',
      label: t('corporationLedger.reason'),
      minWidth: 190,
      formatter: (row) => wrapReason(row.reason)
    },
    { prop: 'status', label: t('corporationLedger.status'), width: 90, formatter: status },
    {
      prop: 'actions',
      label: t('corporationLedger.actions'),
      width: 100,
      formatter: (row) =>
        h(ElButton, { size: 'small', onClick: () => showDetail(row) }, () =>
          t('corporationLedger.details')
        )
    }
  ]
  const {
    columns,
    data,
    loading,
    pagination,
    searchParams,
    getData,
    refreshData,
    handleCurrentChange,
    handleSizeChange
  } = useTable({
    core: {
      apiFn: (params: { current: number; size: number; user_id?: number }) =>
        unwrapContract(
          listCorporationDebts(
            { page: params.current, page_size: params.size, user_id: params.user_id },
            options
          )
        ),
      apiParams: { current: 1, size: 200 },
      columnsFactory: debtColumns
    },
    hooks: {
      onError: (error) => {
        tableError.value = errorKey(error)
      },
      onSuccess: () => {
        tableError.value = ''
      }
    }
  })
  const managerColumns = computed<ColumnOption<CorporationLedgerSummary['managers'][number]>[]>(
    () => [
      {
        prop: 'manager_name',
        label: t('corporationLedger.manager'),
        minWidth: 150,
        formatter: (row) =>
          h(
            ElButton,
            {
              link: true,
              type: 'primary',
              onClick: () => {
                selectedUser.value = row.user_id
                filterManager()
              }
            },
            () => displayName(row.manager_name, row.user_id)
          )
      },
      ...totalKeys.map(
        (key): ColumnOption<CorporationLedgerSummary['managers'][number]> => ({
          prop: key,
          label: t(`corporationLedger.${key}`),
          minWidth: 170,
          formatter: (row) => formatIskPlain(row[key])
        })
      )
    ]
  )
  const historyColumns = computed<ColumnOption<CorporationLedgerRecord>[]>(() => [
    { prop: 'business_date', label: t('corporationLedger.date'), width: 115 },
    {
      prop: 'amount',
      label: t('corporationLedger.amount'),
      minWidth: 170,
      formatter: (row) => formatIskPlain(row.amount)
    },
    {
      prop: 'reason',
      label: t('corporationLedger.reason'),
      minWidth: 170,
      formatter: (row) => wrapReason(row.reason)
    },
    {
      prop: 'operator_name',
      label: t('corporationLedger.operator'),
      minWidth: 125,
      formatter: (row) =>
        h(
          'span',
          { title: formatTime(row.created_at) },
          displayName(row.operator_name, row.operator_id)
        )
    },
    {
      prop: 'status',
      label: t('corporationLedger.status'),
      minWidth: 200,
      formatter: (row) =>
        wrapReason(
          row.reversed_at
            ? `${status(row)}: ${row.reversal_reason} · ${displayName(row.reversed_by_name, row.reversed_by)} · ${formatTime(row.reversed_at)}`
            : status(row)
        )
    },
    {
      prop: 'actions',
      label: t('corporationLedger.actions'),
      width: 100,
      formatter: (row) =>
        row.reversed_at
          ? ''
          : h(
              ElButton,
              {
                size: 'small',
                disabled: saving.value,
                onClick: () => open('reverseRepayment', row.id)
              },
              () => t('corporationLedger.reverse')
            )
    }
  ])
  let summaryRevision = 0
  async function loadSummary() {
    const revision = ++summaryRevision
    summaryLoading.value = true
    summaryError.value = ''
    try {
      const value = await unwrapContract(getCorporationLedgerSummary(options))
      if (revision === summaryRevision) summary.value = value
    } catch (error) {
      if (revision === summaryRevision) {
        summary.value = undefined
        summaryError.value = errorKey(error)
      }
    } finally {
      if (revision === summaryRevision) summaryLoading.value = false
    }
  }
  async function refresh() {
    await Promise.all([loadSummary(), refreshData()])
  }
  function filterManager() {
    searchParams.user_id = selectedUser.value || undefined
    void getData({ current: 1 })
  }
  let detailRevision = 0
  async function loadDetail() {
    const revision = ++detailRevision
    detail.value = undefined
    detailLoading.value = true
    detailError.value = ''
    try {
      const value = await unwrapContract(
        getCorporationDebt(detailId.value, { page: detailPage.value, page_size: 200 }, options)
      )
      if (revision === detailRevision) detail.value = value
    } catch (error) {
      if (revision === detailRevision) detailError.value = errorKey(error)
    } finally {
      if (revision === detailRevision) detailLoading.value = false
    }
  }
  function showDetail(row: CorporationDebt) {
    detailId.value = row.id
    detailPage.value = 1
    detailVisible.value = true
    void loadDetail()
  }
  function changeDetailPage(page: number) {
    detailPage.value = page
    void loadDetail()
  }
  let userRevision = 0
  async function searchUsers(keyword: string) {
    const revision = ++userRevision
    usersLoading.value = true
    usersError.value = ''
    try {
      const value = await unwrapContract(
        listSystemUsers({ keyword, current: 1, size: 50 }, options)
      )
      if (revision === userRevision) users.value = value.list
    } catch {
      if (revision === userRevision) {
        users.value = []
        usersError.value = 'corporationLedger.errors.users'
      }
    } finally {
      if (revision === userRevision) usersLoading.value = false
    }
  }
  function open(mode: Mode, id = 0) {
    const date = new Date()
    form.value = {
      mode,
      id,
      reason: '',
      date: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
      requestId: crypto.randomUUID()
    }
    formError.value = ''
    if (mode === 'debt') void searchUsers('')
  }
  function closeForm(value: boolean) {
    if (!value && !saving.value) form.value = undefined
  }
  async function submit() {
    if (!form.value || saving.value) return
    const current = { ...form.value }
    saving.value = true
    formError.value = ''
    try {
      const body = {
        amount: Number(current.amount),
        reason: current.reason,
        business_date: current.date,
        request_id: current.requestId
      }
      if (current.mode === 'debt')
        await unwrapContract(
          createCorporationDebt({ ...body, user_id: current.user || 0 }, options)
        )
      else if (current.mode === 'repayment')
        await unwrapContract(createCorporationRepayment(current.id, body, options))
      else if (current.mode === 'reverseDebt')
        await unwrapContract(
          reverseCorporationDebt(current.id, { reason: current.reason }, options)
        )
      else
        await unwrapContract(
          reverseCorporationRepayment(current.id, { reason: current.reason }, options)
        )
      form.value = undefined
      ElMessage.success(t('corporationLedger.saved'))
      void refresh()
      if (detailVisible.value) void loadDetail()
    } catch (error) {
      formError.value = errorKey(error)
    } finally {
      saving.value = false
    }
  }
  onMounted(loadSummary)
</script>
<style scoped>
  .ledger-page,
  .ledger-detail {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }
  .ledger-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .ledger-toolbar h2 {
    margin: 0 0 6px;
    font-size: 20px;
  }
  .ledger-toolbar h3 {
    margin: 0;
  }
  .ledger-totals {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 16px;
    padding: 8px 0;
  }
  .ledger-totals span {
    margin-left: 4px;
  }
  .ledger-totals strong {
    display: inline-block;
    margin-top: 8px;
    font-size: 20px;
    overflow-wrap: anywhere;
    font-variant-numeric: tabular-nums;
  }
  .ledger-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
  }
  .ledger-number {
    width: 100%;
  }
  .ledger-form-actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 16px;
  }
  .ledger-reason {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  @media (max-width: 640px) {
    .ledger-totals {
      grid-template-columns: 1fr;
    }
  }
</style>
