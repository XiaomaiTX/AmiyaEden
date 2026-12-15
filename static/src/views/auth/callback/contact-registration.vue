<template>
  <form
    class="contact-registration"
    aria-labelledby="registration-title"
    :aria-busy="!ready || saving"
    @submit.prevent="submit"
  >
    <div class="registration-language" role="group" :aria-label="t('registration.language')">
      <el-button
        text
        size="small"
        lang="zh-CN"
        :type="locale === LanguageEnum.ZH ? 'primary' : 'default'"
        :aria-pressed="locale === LanguageEnum.ZH"
        @click="changeLanguage(LanguageEnum.ZH)"
        >{{ t('registration.chinese') }}</el-button
      >
      <el-button
        text
        size="small"
        lang="en"
        :type="locale === LanguageEnum.EN ? 'primary' : 'default'"
        :aria-pressed="locale === LanguageEnum.EN"
        @click="changeLanguage(LanguageEnum.EN)"
        >{{ t('registration.english') }}</el-button
      >
    </div>
    <header class="registration-heading">
      <h1 id="registration-title">{{ t('registration.title') }}</h1>
      <p>{{ t('registration.intro') }}</p>
    </header>
    <div class="registration-identity">
      <div class="registration-portrait" aria-hidden="true">
        <span>{{ character.slice(0, 1) }}</span>
        <img
          v-if="characterId && !portraitFailed"
          :src="buildEveCharacterPortraitUrl(characterId)"
          alt=""
          @error="portraitFailed = true"
        />
      </div>
      <div class="registration-character">
        <span>{{ t('registration.character') }}</span>
        <strong>{{ character || t('common.loading') }}</strong>
      </div>
    </div>
    <div class="registration-field">
      <label for="registration-nickname"
        >{{ t('registration.nickname')
        }}<span class="registration-required" aria-hidden="true">*</span></label
      >
      <el-input
        id="registration-nickname"
        v-model="form.nickname"
        minlength="2"
        maxlength="20"
        required
        :placeholder="t('registration.nicknamePlaceholder')"
        aria-describedby="registration-nickname-hint"
      />
      <small id="registration-nickname-hint" class="registration-hint">{{
        t('registration.nicknameHint')
      }}</small>
    </div>
    <el-radio-group
      v-model="contactMethod"
      class="registration-contact-method"
      aria-labelledby="registration-contact-method-label"
      @change="error = ''"
    >
      <span id="registration-contact-method-label" class="registration-legend"
        >{{ t('registration.contactMethod')
        }}<span class="registration-required" aria-hidden="true">*</span></span
      >
      <div class="registration-options">
        <el-radio value="qq" class="registration-option">{{ t('registration.qq') }}</el-radio>
        <el-radio value="discord_id" class="registration-option">{{
          t('registration.discord')
        }}</el-radio>
      </div>
    </el-radio-group>
    <div class="registration-field">
      <label for="registration-contact"
        >{{ t(contactMethod === 'qq' ? 'registration.qq' : 'registration.discordId')
        }}<span class="registration-required" aria-hidden="true">*</span></label
      >
      <el-input
        id="registration-contact"
        :key="contactMethod"
        v-model="form[contactMethod]"
        maxlength="20"
        :inputmode="contactMethod === 'qq' ? 'numeric' : 'text'"
        :pattern="contactMethod === 'qq' ? '[0-9]*' : undefined"
        aria-required="true"
        :placeholder="
          t(
            contactMethod === 'qq'
              ? 'registration.qqPlaceholder'
              : 'registration.discordPlaceholder'
          )
        "
      />
    </div>
    <p v-if="error" role="alert" class="registration-error">{{
      error.startsWith('registration.') ? t(error) : error
    }}</p>
    <el-button
      class="registration-submit"
      native-type="submit"
      type="primary"
      :disabled="!ready"
      :loading="saving"
      >{{ t('registration.submit') }}</el-button
    >
    <el-button class="registration-login" text @click="emit('login')">{{
      t('login.callback.retry')
    }}</el-button>
  </form>
</template>

<script setup lang="ts">
  import { useI18n } from 'vue-i18n'
  import { unwrapContract } from '@/api/response'
  import { completeEveRegistration, getEveRegistration } from '@/api/generated/client'

  import { HttpError } from '@/utils/http/error'
  import { buildEveCharacterPortraitUrl } from '@/utils/eve-image'
  import { LanguageEnum } from '@/enums/appEnum'
  import { setAppLocale } from '@/locales'
  import { useUserStore } from '@/store/modules/user'

  const props = defineProps<{ ticket: string }>()
  const emit = defineEmits<{ completed: [token: string]; login: [] }>()
  const { t, locale } = useI18n()
  const userStore = useUserStore()
  async function changeLanguage(language: LanguageEnum) {
    await setAppLocale(language)
    userStore.setLanguage(language)
  }
  const form = reactive({ nickname: '', qq: '', discord_id: '' })
  const character = ref('')
  const characterId = ref(0)
  const portraitFailed = ref(false)
  const contactMethod = ref<'qq' | 'discord_id'>('qq')
  const ready = ref(false)
  const saving = ref(false)
  const error = ref('')

  onMounted(async () => {
    try {
      const info = await unwrapContract(
        getEveRegistration({ 'X-Registration-Token': props.ticket }, { showErrorMessage: false })
      )
      character.value = info.character_name
      characterId.value = info.character_id
      ready.value = true
    } catch {
      error.value = 'registration.expired'
    }
  })

  async function submit() {
    if (saving.value || !ready.value) return
    if (Array.from(form.nickname.trim()).length < 2) {
      error.value = 'registration.nicknameLength'
      return
    }
    if (!form[contactMethod.value].trim()) {
      error.value = 'registration.contactRequired'
      return
    }
    saving.value = true
    error.value = ''
    try {
      const result = await unwrapContract(
        completeEveRegistration(
          {
            nickname: form.nickname,
            qq: contactMethod.value === 'qq' ? form.qq : '',
            discord_id: contactMethod.value === 'discord_id' ? form.discord_id : ''
          },
          { 'X-Registration-Token': props.ticket }
        )
      )
      emit('completed', result.token)
    } catch (err) {
      if (!(err instanceof HttpError && err.code === 409))
        error.value = err instanceof Error ? err.message : 'registration.failed'
    } finally {
      saving.value = false
    }
  }
</script>

<style scoped>
  .contact-registration {
    --reg-surface: var(--el-bg-color);
    --reg-text: var(--el-text-color-primary);
    --reg-muted: var(--el-text-color-regular);
    --reg-border: var(--el-border-color);
    --reg-tint: var(--el-fill-color-light);
    --reg-accent: var(--el-color-primary);
    box-sizing: border-box;
    width: 100%;
    max-width: 460px;
    padding: 36px;
    border: 1px solid var(--reg-border);
    border-radius: 20px;
    background: var(--reg-surface);
    color: var(--reg-text);
    box-shadow: 0 16px 48px -20px rgb(32 48 71 / 18%);
    text-align: left;
    font-size: 14px;
    line-height: 1.5;
  }

  .registration-heading h1 {
    margin: 0;
    font-size: 25px;
    font-weight: 650;
    letter-spacing: -0.5px;
    line-height: 1.4;
  }

  .registration-heading p {
    margin: 8px 0 0;
    color: var(--reg-muted);
    line-height: 1.8;
  }

  .registration-identity {
    display: flex;
    align-items: center;
    gap: 14px;
    margin: 26px 0;
    padding: 14px;
    border-radius: 12px;
    background: var(--reg-tint);
  }

  .registration-portrait {
    position: relative;
    display: grid;
    flex: 0 0 52px;
    width: 52px;
    height: 52px;
    place-items: center;
    overflow: hidden;
    border-radius: 9px;
    background: var(--reg-border);
    color: var(--reg-muted);
    font-size: 22px;
  }

  .registration-portrait img {
    position: absolute;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .registration-character {
    display: grid;
    min-width: 0;
    gap: 3px;
  }

  .registration-character > span {
    color: var(--reg-muted);
    font-size: 12px;
  }

  .registration-character strong {
    overflow-wrap: anywhere;
    font-size: 16px;
    font-weight: 600;
  }

  .registration-field {
    display: grid;
    gap: 9px;
  }

  .registration-contact-method {
    min-width: 0;
    margin: 23px 0 18px;
  }

  .registration-legend {
    display: block;
    margin-bottom: 9px;
    color: var(--reg-text);
    font-size: 13px;
    font-weight: 550;
  }

  .registration-field > span,
  .registration-field > label {
    color: var(--reg-text);
    font-size: 13px;
    font-weight: 550;
  }

  .registration-options {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }

  .registration-option {
    min-height: 44px;
    margin: 0;
    padding: 10px 14px;
    border: 1px solid var(--reg-border);
    border-radius: 8px;
    color: var(--reg-text);
    cursor: pointer;
  }

  .registration-option.is-checked {
    border-color: var(--reg-accent);
    background: var(--reg-tint);
    color: var(--reg-accent);
  }

  .registration-option :deep(.el-radio__label) {
    padding-right: 0;
    color: inherit;
    font-size: 14px;
  }

  .registration-option :deep(.el-radio__input.is-checked .el-radio__inner) {
    border-color: var(--reg-accent);
    background: var(--reg-accent);
  }

  .registration-option :deep(.el-radio__input.is-checked + .el-radio__label) {
    color: var(--reg-accent);
  }

  .registration-option :deep(.el-radio__inner) {
    width: 16px;
    height: 16px;
  }

  .registration-option:has(:focus-visible) {
    outline: 3px solid color-mix(in srgb, var(--reg-accent) 20%, transparent);
    outline-offset: 2px;
  }

  .registration-error {
    margin: 14px 0 0;
    color: var(--el-color-danger);
    font-size: 13px;
    line-height: 1.7;
  }

  .contact-registration .registration-submit {
    width: 100%;
    height: 44px;
    margin: 28px 0 0;
    border-radius: 8px;
    font-size: 14px;
    font-weight: 550;
  }

  .contact-registration .registration-login {
    display: flex;
    width: 100%;
    height: 36px;
    margin: 10px 0 0;
    font-size: 13px;
  }

  .registration-field :deep(.el-input__wrapper) {
    min-height: 44px;
    padding: 0 13px;
    border-radius: 8px;
    background: var(--reg-surface);
    box-shadow: 0 0 0 1px var(--reg-border) inset;
  }
  .registration-field :deep(.el-input__wrapper.is-focus) {
    box-shadow:
      0 0 0 1px var(--reg-accent) inset,
      0 0 0 3px color-mix(in srgb, var(--reg-accent) 15%, transparent);
  }
  .registration-field :deep(.el-input__inner) {
    height: 44px;
    color: var(--reg-text);
    font-size: 14px;
  }
  .registration-field :deep(.el-input__inner::placeholder) {
    color: var(--reg-muted);
  }

  .registration-language {
    display: flex;
    justify-content: flex-end;
    gap: 2px;
    margin: -10px -8px 16px 0;
  }
  .registration-required {
    margin-left: 4px;
    color: var(--el-color-danger);
  }
  .registration-hint {
    color: var(--reg-muted);
    font-size: 12px;
  }

  @media (max-width: 520px) {
    .contact-registration {
      padding: 28px 24px;
      border-radius: 16px;
    }

    .registration-heading h1 {
      font-size: 23px;
    }
  }
</style>
