<template>
  <div class="info-esi-check-page">
    <ElCard class="art-card" shadow="never">
      <template #header>
        <span class="font-semibold">{{ $t('info.esiCheckOverview') }}</span>
      </template>
      <ElAlert v-if="failed" type="error" :closable="false" :title="$t('httpMsg.requestFailed')"
        ><ElButton @click="loadData">{{ $t('common.retry') }}</ElButton></ElAlert
      >
      <OverviewMatrix
        v-else
        :scopes="scopes"
        :characters="characters"
        :loading="loading"
        @select-character="onSelectCharacter"
      />
    </ElCard>

    <ElCard v-if="!failed && characters.length" class="art-card mt-4" shadow="never">
      <template #header>
        <span class="font-semibold">{{ $t('info.esiCheckDetail') }}</span>
      </template>
      <CharacterDetail
        :scopes="scopes"
        :characters="characters"
        :selected-character-id="selectedCharacterId"
        @update:selected-character-id="onSelectCharacter"
      />
    </ElCard>
  </div>
</template>

<script setup lang="ts">
  import type { EveSsoScope } from '@/api/generated/client'
  import { unwrapContract } from '@/api/response'
  import { listEveSsoScopes, listMyEveCharacters } from '@/api/generated/client'

  import OverviewMatrix from './modules/overview-matrix.vue'
  import CharacterDetail from './modules/character-detail.vue'

  defineOptions({ name: 'EveInfoEsiCheck' })

  const scopes = ref<EveSsoScope[]>([])
  const characters = ref<Api.Auth.EveCharacter[]>([])
  const failed = ref(false)
  const loading = ref(true)
  const selectedCharacterId = ref<number>()

  const onSelectCharacter = (characterId: number) => {
    selectedCharacterId.value = characterId
  }

  const loadData = async () => {
    loading.value = true
    failed.value = false
    try {
      const [scopesRes, charactersRes] = await Promise.all([
        unwrapContract(listEveSsoScopes()),
        unwrapContract(listMyEveCharacters())
      ])
      scopes.value = scopesRes ?? []
      characters.value = charactersRes ?? []
      if (characters.value.length > 0 && !selectedCharacterId.value) {
        selectedCharacterId.value = characters.value[0].character_id
      }
    } catch {
      failed.value = true
    } finally {
      loading.value = false
    }
  }

  onMounted(() => {
    loadData()
  })
</script>
