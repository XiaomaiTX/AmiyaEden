<!-- 用户菜单 -->
<template>
  <ElPopover
    ref="userMenuPopover"
    placement="bottom-end"
    :width="240"
    :hide-after="0"
    :offset="10"
    trigger="click"
    @show="focusMenu"
    :show-arrow="false"
    popper-class="user-menu-popover"
    popper-style="padding: 5px 16px;"
  >
    <template #reference>
      <button
        ref="trigger"
        type="button"
        :aria-label="$t('common.user')"
        @keydown.esc.stop="closeUserMenu"
      >
        <img
          class="size-8.5 mr-5 c-p rounded-full max-sm:w-6.5 max-sm:h-6.5 max-sm:mr-[16px]"
          :src="userAvatar || '@imgs/user/avatar.webp'"
          alt=""
      /></button>
    </template>
    <template #default>
      <div ref="panel" class="pt-3" @keydown.esc.stop="closeUserMenu">
        <div class="flex-c pb-1 px-0">
          <img
            class="w-10 h-10 mr-3 ml-0 overflow-hidden rounded-full float-left"
            :src="userAvatar || '@imgs/user/avatar.webp'"
          />
          <div class="w-[calc(100%-60px)] h-full">
            <span class="block text-sm font-medium text-g-800 truncate">{{
              userInfo.userName
            }}</span>
            <span class="block mt-0.5 text-xs leading-5 text-g-500 whitespace-normal break-words">
              {{ localizedRoleNames }}
            </span>
          </div>
        </div>
        <div class="py-4 mt-3 border-t border-g-300/80">
          <RouterLink class="btn-item" to="/characters" @click="closeUserMenu">
            <ArtSvgIcon icon="ri:user-3-line" />
            <span>{{ $t('topBar.user.userCenter') }}</span>
          </RouterLink>
          <div class="w-full h-px my-2 bg-g-300/80"></div>
          <button type="button" class="log-out c-p w-full" @click="loginOut">
            {{ $t('topBar.user.logout') }}
          </button>
        </div>
      </div>
    </template>
  </ElPopover>
</template>

<script setup lang="ts">
  import { useI18n } from 'vue-i18n'

  import { ElMessageBox } from 'element-plus'
  import { buildEveCharacterPortraitUrl } from '@/utils/eve-image'
  import { useUserStore } from '@/store/modules/user'
  import { getRoleNames } from '@/utils/i18n/role'

  defineOptions({ name: 'ArtUserMenu' })

  const { t } = useI18n()
  const userStore = useUserStore()

  const { getUserInfo: userInfo } = storeToRefs(userStore)
  const userMenuPopover = ref()
  const userAvatar = computed(() =>
    buildEveCharacterPortraitUrl(userInfo.value.primaryCharacterId ?? 0)
  )
  const localizedRoleNames = computed(() => getRoleNames(userInfo.value.roles ?? []).join(', '))

  const trigger = ref<HTMLButtonElement>()
  const panel = ref<HTMLElement>()
  const focusMenu = () => panel.value?.querySelector('a')?.focus()

  /**
   * 用户登出确认
   */
  const loginOut = (): void => {
    closeUserMenu()
    setTimeout(() => {
      ElMessageBox.confirm(t('common.logOutTips'), t('common.tips'), {
        confirmButtonText: t('common.confirm'),
        cancelButtonText: t('common.cancel'),
        customClass: 'login-out-dialog'
      }).then(() => {
        userStore.logOut()
      })
    }, 200)
  }

  /**
   * 关闭用户菜单弹出层
   */
  const closeUserMenu = (): void => {
    userMenuPopover.value.hide()
    trigger.value?.focus()
  }
</script>

<style scoped>
  @reference '@styles/core/tailwind.css';

  @layer components {
    .btn-item {
      @apply flex items-center p-2 mb-3 select-none rounded-md cursor-pointer last:mb-0;

      span {
        @apply text-sm;
      }

      .art-svg-icon {
        @apply mr-2 text-base;
      }

      &:hover {
        background-color: var(--art-gray-200);
      }
    }
  }

  .log-out {
    @apply py-1.5
    mt-5
    text-xs
    text-center
    border
    border-g-400
    rounded-md
    transition-all
    duration-200
    hover:shadow-xl;
  }
</style>
