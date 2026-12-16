<!-- 钱包列表子模块 -->
<template>
  <ArtTableHeader v-model:columns="columnChecks" :loading="loading" @refresh="refreshData">
    <template #left>
      <ElInput
        v-model="userKeywordFilter"
        :placeholder="$t('walletAdmin.placeholders.userKeywordFilter')"
        clearable
        style="width: 240px"
        @clear="handleSearch"
        @keyup.enter="handleSearch"
      />
      <ElButton type="primary" @click="handleSearch">{{ $t('common.search') }}</ElButton>
    </template>
  </ArtTableHeader>

  <ArtTable
    :loading="loading"
    :data="data"
    :columns="columns"
    :pagination="pagination"
    visual-variant="ledger"
    @sort-change="handleSortChange"
    @pagination:size-change="handleSizeChange"
    @pagination:current-change="handleCurrentChange"
  />
</template>

<script setup lang="ts">
  import type { SystemWalletListInput, SystemWalletListItem } from '@/api/generated/client'
  import { useI18n } from 'vue-i18n'
  import ArtButtonTable from '@/components/core/forms/art-button-table/index.vue'
  import { useTable } from '@/hooks/core/useTable'
  import { adminListSystemWallets } from '@/api/generated/client'
  import { unwrapContract } from '@/api/response'
  import { formatFuxiCoinAmount, formatTime } from '@utils/common'

  defineOptions({ name: 'WalletList' })
  const { t } = useI18n()

  type Wallet = SystemWalletListItem
  const userKeywordFilter = ref('')

  const emit = defineEmits<{
    (e: 'adjust', userId: number, action: 'add' | 'deduct' | 'set'): void
    (e: 'viewTransactions', userId: number): void
  }>()

  const {
    columns,
    columnChecks,
    data,
    loading,
    pagination,
    handleSizeChange,
    handleCurrentChange,
    refreshData,
    getData,
    searchParams
  } = useTable({
    core: {
      apiFn: (params: SystemWalletListInput) =>
        unwrapContract(adminListSystemWallets(params ?? { current: 1, size: 200 })),
      apiParams: { current: 1, size: 200, sort_by: 'updated_at', sort_order: 'desc' },
      columnsFactory: () => [
        { type: 'index', width: 60, label: '#' },
        {
          prop: 'user_id',
          label: t('walletAdmin.transactions.userId'),
          width: 100,
          sortable: 'custom'
        },
        {
          prop: 'character_name',
          label: t('walletAdmin.transactions.characterName'),
          minWidth: 160,
          sortable: 'custom',
          formatter: (row: Wallet) => h('span', {}, row.character_name || '-')
        },
        {
          prop: 'balance',
          label: t('walletAdmin.wallets.balance'),
          minWidth: 180,
          sortable: 'custom',
          formatter: (row: Wallet) =>
            h(
              'span',
              { class: row.balance >= 0 ? 'text-green-600 font-bold' : 'text-red-500 font-bold' },
              formatFuxiCoinAmount(row.balance)
            )
        },
        {
          prop: 'updated_at',
          label: t('common.updatedAt'),
          minWidth: 200,
          sortable: 'custom',
          formatter: (row: Wallet) => h('span', {}, formatTime(row.updated_at))
        },
        {
          prop: 'actions',
          label: t('common.operation'),
          width: 220,
          fixed: 'right',
          formatter: (row: Wallet) =>
            h('div', { class: 'flex gap-1' }, [
              h(ArtButtonTable, {
                target: row.character_name || row.user_id,
                label: t('walletAdmin.actions.add'),
                elType: 'success',
                onClick: () => emit('adjust', row.user_id, 'add')
              }),
              h(ArtButtonTable, {
                target: row.character_name || row.user_id,
                label: t('walletAdmin.actions.deduct'),
                elType: 'warning',
                onClick: () => emit('adjust', row.user_id, 'deduct')
              }),
              h(ArtButtonTable, {
                target: row.character_name || row.user_id,
                label: t('walletAdmin.actions.transactions'),
                elType: 'primary',
                onClick: () => emit('viewTransactions', row.user_id)
              })
            ])
        }
      ]
    }
  })

  const handleSearch = () => {
    Object.assign(searchParams, {
      current: 1,
      user_keyword: userKeywordFilter.value.trim() || undefined
    })
    getData()
  }

  const handleSortChange = (sort: { prop?: string; order?: 'ascending' | 'descending' | null }) => {
    if (!sort.prop || !sort.order) {
      Object.assign(searchParams, {
        sort_by: 'updated_at',
        sort_order: 'desc'
      })
      getData()
      return
    }

    Object.assign(searchParams, {
      sort_by: sort.prop,
      sort_order: sort.order === 'descending' ? 'desc' : 'asc'
    })
    getData()
  }

  defineExpose({ refreshData })
</script>
