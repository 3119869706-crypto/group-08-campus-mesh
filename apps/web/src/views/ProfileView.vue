<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import type {
  ProfileMode,
  ProfilePublicJwk
} from '@campusmesh/shared'
import { PROFILE_FIELD_LIMITS } from '@campusmesh/shared'
import { ApiRequestError, saveProfileApi } from '../api'
import { useWallIdentity } from '../composables/wall/useWallIdentity'
import {
  computeIdentityCode,
  exportPublicJwk,
  generateProfileKeyPair,
  signProfile,
  verifyProfileSignature,
  type ProfileKeyPair
} from '../lib/profile/crypto'
import {
  clearProfileKeyPair,
  loadProfileKeyPair,
  saveProfileKeyPair,
  type StoredProfileKeyPair
} from '../lib/profile/key-store'
import {
  clearProfileRecord,
  loadProfileRecord,
  saveProfileRecord,
  toLocalProfileRecord,
  type LocalProfileRecord
} from '../lib/profile/store'
import {
  buildProfilePayload,
  hasProfileFormErrors,
  normalizeProfileForm,
  validateProfileForm,
  type ProfileFieldName,
  type ProfileFormFields
} from '../lib/profile/payload'

type Phase = 'loading' | 'ready' | 'locked' | 'fatal'
type StatusTone = 'ok' | 'warn' | 'error' | 'idle'

const { anonId, ensureIdentity, clearIdentity } = useWallIdentity()

const limits = PROFILE_FIELD_LIMITS
const cryptoAvailable = typeof globalThis.crypto?.subtle !== 'undefined'

// 表单
const displayName = ref('')
const school = ref('')
const major = ref('')
const grade = ref('')
const bio = ref('')
const mode = ref<ProfileMode>('anonymous')
const touched = ref<Partial<Record<ProfileFieldName, boolean>>>({})
const submitted = ref(false)

// 密钥/身份状态。CryptoKey 不能被 Vue 深度代理，使用 shallowRef。
const keyPair = shallowRef<ProfileKeyPair | null>(null)
const publicJwk = shallowRef<ProfilePublicJwk | null>(null)
const identityCode = ref('')
const savedRecord = shallowRef<LocalProfileRecord | null>(null)

// 页面状态
const phase = ref<Phase>('loading')
const loadingText = '正在检查本机资料密钥…'
const loadError = ref('')
const keyStoreWarning = ref('')
const saveError = ref('')
const notice = ref('')
const statusText = ref(loadingText)
const statusTone = ref<StatusTone>('idle')
const saving = ref(false)
const resetting = ref(false)
const confirmResetVisible = ref(false)
const copied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | undefined

const formFields = computed<ProfileFormFields>(() => ({
  displayName: displayName.value,
  school: school.value,
  major: major.value,
  grade: grade.value,
  bio: bio.value
}))

const formErrors = computed(() => validateProfileForm(formFields.value))
const formValid = computed(() => !hasProfileFormErrors(formErrors.value))

const touchedOrSubmitted = computed(() => submitted.value)

const inputsDisabled = computed(
  () => phase.value !== 'ready' || saving.value || resetting.value
)
const canSubmit = computed(
  () => phase.value === 'ready' && !saving.value && !resetting.value && !!keyPair.value
)
const hasSavedProfile = computed(
  () => typeof savedRecord.value?.signature === 'string' && !!savedRecord.value.signature
)

const isDirty = computed(() => {
  const record = savedRecord.value
  if (!record) return true
  const current = normalizeProfileForm(formFields.value)
  return (
    current.displayName !== record.displayName ||
    current.school !== record.school ||
    current.major !== record.major ||
    current.grade !== record.grade ||
    current.bio !== record.bio ||
    mode.value !== record.mode
  )
})

function showError(field: ProfileFieldName): string {
  if (!touchedOrSubmitted.value && !touched.value[field]) return ''
  return formErrors.value[field] ?? ''
}

function touch(field: ProfileFieldName): void {
  touched.value = { ...touched.value, [field]: true }
}

function fieldLength(field: ProfileFieldName): number {
  return formFields.value[field].length
}

function setStatus(text: string, tone: StatusTone): void {
  statusText.value = text
  statusTone.value = tone
}

function fillForm(record: {
  displayName: string
  school: string
  major: string
  grade: string
  bio: string
  mode: ProfileMode
}): void {
  displayName.value = record.displayName
  school.value = record.school
  major.value = record.major
  grade.value = record.grade
  bio.value = record.bio
  mode.value = record.mode
}

function clearForm(): void {
  fillForm({
    displayName: '',
    school: '',
    major: '',
    grade: '',
    bio: '',
    mode: 'anonymous'
  })
}

function modeLabel(value: ProfileMode): string {
  return value === 'public' ? '公开资料' : '匿名模式'
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

// ---------- 初始化 ----------

async function initialize(): Promise<void> {
  phase.value = 'loading'
  loadError.value = ''
  saveError.value = ''
  keyStoreWarning.value = ''
  keyPair.value = null
  publicJwk.value = null
  identityCode.value = ''
  savedRecord.value = null
  touched.value = {}
  submitted.value = false
  setStatus(loadingText, 'idle')

  if (!cryptoAvailable) {
    phase.value = 'fatal'
    loadError.value =
      '当前浏览器不支持 Web Crypto，或页面不在安全上下文（HTTPS / localhost）中，无法生成和保存资料密钥。'
    setStatus('浏览器不支持 Web Crypto，无法生成资料密钥。', 'error')
    return
  }

  try {
    const currentAnonId = await ensureIdentity()

    let record = loadProfileRecord()
    if (record && record.anonId !== currentAnonId) {
      // 本机记录属于旧匿名身份（例如校园墙在身份失效后重建了身份）：
      // 丢弃旧资料缓存和旧私钥，避免把旧身份码复用到新身份上。
      clearProfileRecord()
      record = null
      await clearProfileKeyPair().catch(() => undefined)
    }

    let storedKey: StoredProfileKeyPair | null = null
    let keyStoreError = ''
    try {
      storedKey = await loadProfileKeyPair()
    } catch (error) {
      keyStoreError = errorMessage(error, 'IndexedDB 不可用')
    }
    if (storedKey && storedKey.anonId !== currentAnonId) {
      // 密钥绑定的是另一个匿名身份，不能复用
      storedKey = null
      await clearProfileKeyPair().catch(() => undefined)
    }

    if (record) {
      fillForm(record)
      identityCode.value = record.code
      publicJwk.value = record.publicKey
      savedRecord.value = record

      if (!storedKey) {
        phase.value = 'locked'
        if (keyStoreError) {
          loadError.value = `本机密钥存储不可用：${keyStoreError}`
        }
        setStatus('本机缺少资料私钥，无法再编辑此身份码；可查看身份码或重置本机身份。', 'warn')
        return
      }

      let pairJwk: ProfilePublicJwk
      let pairCode: string
      try {
        pairJwk = await exportPublicJwk(storedKey.publicKey)
        pairCode = await computeIdentityCode(storedKey.publicKey)
      } catch {
        phase.value = 'locked'
        setStatus('本机资料密钥无法读取，不能编辑此身份码；请重置本机身份。', 'error')
        return
      }
      if (
        pairJwk.x !== record.publicKey.x ||
        pairJwk.y !== record.publicKey.y ||
        pairCode !== record.code
      ) {
        phase.value = 'locked'
        setStatus('本机私钥与已保存的身份码不匹配，无法编辑；请重置本机身份。', 'error')
        return
      }

      keyPair.value = { publicKey: storedKey.publicKey, privateKey: storedKey.privateKey }
      phase.value = 'ready'

      if (record.signature && record.updatedAt) {
        const payload = buildProfilePayload({
          code: record.code,
          fields: record,
          mode: record.mode
        })
        const verified = await verifyProfileSignature(payload, record.signature, record.publicKey)
        if (verified) {
          setStatus('本机签名复验通过 · 仅本设备可编辑', 'ok')
        } else {
          setStatus('本地保存的签名复验失败；请重新保存，或重置本机身份。', 'error')
        }
      } else {
        setStatus('资料密钥已就绪；保存后由服务器验证签名。', 'idle')
      }
      return
    }

    // 没有本机资料记录：复用同一匿名身份的已有密钥，或生成新密钥。
    let pair: ProfileKeyPair
    if (storedKey) {
      pair = { publicKey: storedKey.publicKey, privateKey: storedKey.privateKey }
    } else {
      pair = await generateProfileKeyPair()
    }
    const jwk = await exportPublicJwk(pair.publicKey)
    const code = await computeIdentityCode(pair.publicKey)

    keyPair.value = pair
    publicJwk.value = jwk
    identityCode.value = code

    if (!storedKey) {
      try {
        await saveProfileKeyPair(currentAnonId, pair)
      } catch (error) {
        keyStoreWarning.value =
          `本浏览器无法持久保存私钥（${errorMessage(error, 'IndexedDB 不可用')}）。` +
          '本次仍可签名保存，但刷新后本机将缺少私钥，无法继续编辑这个身份码。'
      }
    }

    const fresh: LocalProfileRecord = {
      anonId: currentAnonId,
      publicKey: jwk,
      code,
      displayName: '',
      school: '',
      major: '',
      grade: '',
      bio: '',
      mode: 'anonymous'
    }
    if (!saveProfileRecord(fresh)) {
      keyStoreWarning.value =
        keyStoreWarning.value || '公开 JWK 未能写入 localStorage，刷新后可能需要重新生成资料密钥。'
    }
    savedRecord.value = fresh
    clearForm()
    phase.value = 'ready'
    setStatus('资料密钥仅保存在本机；保存资料后由服务器验证签名。', 'idle')
  } catch (error) {
    phase.value = 'fatal'
    loadError.value = errorMessage(error, '初始化个人资料失败')
    setStatus(`初始化失败：${loadError.value}`, 'error')
  }
}

// ---------- 保存 / 模式切换 ----------

function describeSaveError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    switch (error.data.code) {
      case 'NOT_AUTHENTICATED':
        return '匿名身份已失效（服务端可能已重启）。请重置本机身份后再保存。'
      case 'INVALID_SIGNATURE':
        return '服务器拒绝了资料签名：签名无法用公钥验证。请重试；若仍失败，请重置本机身份。'
      case 'PROFILE_CODE_MISMATCH':
        return '身份特征码与公钥不匹配，服务器已拒绝。请重置本机身份。'
      case 'PROFILE_KEY_MISMATCH':
        return '该匿名身份已绑定其他密钥，不能更换身份码。请重置本机身份；旧身份码与历史帖子仍保留，但无法再由本机编辑。'
      case 'PROFILE_CODE_TAKEN':
        return '该身份特征码已被其他匿名身份占用。请重置本机身份。'
      default:
        return error.message
    }
  }
  return `签名或保存失败：${errorMessage(error, '未知错误')}`
}

async function persistProfile(source: 'manual' | 'mode'): Promise<boolean> {
  if (saving.value) return false
  saveError.value = ''
  notice.value = ''

  if (hasProfileFormErrors(formErrors.value)) {
    submitted.value = true
    saveError.value = '请先修正标红的资料字段，再保存并验证签名。'
    return false
  }

  const pair = keyPair.value
  const jwk = publicJwk.value
  const code = identityCode.value
  const currentAnonId = anonId.value
  if (!pair || !jwk || !code || !currentAnonId) {
    saveError.value = '资料密钥不可用，无法签名。请重置本机身份后重试。'
    return false
  }

  saving.value = true
  try {
    const payload = buildProfilePayload({ code, fields: formFields.value, mode: mode.value })
    // 私钥只在本机参与签名；发送给服务器的只有公钥、资料、签名与 anonId。
    const signature = await signProfile(payload, pair.privateKey)
    const saved = await saveProfileApi({
      anonId: currentAnonId,
      publicKey: jwk,
      profile: payload,
      signature
    })

    const record = toLocalProfileRecord(saved, signature)
    savedRecord.value = record
    const cached = saveProfileRecord(record)
    fillForm(record)
    submitted.value = false
    touched.value = {}
    setStatus('资料签名已验证 · 仅本设备可编辑', 'ok')
    notice.value =
      source === 'mode'
        ? `已切换到${modeLabel(record.mode)}，模式切换已签名并通过服务器验证`
        : cached
          ? '资料已保存并通过服务器签名校验'
          : '资料已保存并通过服务器签名校验（本机缓存未能写入，刷新后请重新保存）'
    return true
  } catch (error) {
    const message = describeSaveError(error)
    saveError.value = message
    setStatus(message, 'error')
    return false
  } finally {
    saving.value = false
  }
}

async function submitProfile(): Promise<void> {
  submitted.value = true
  await persistProfile('manual')
}

async function onModeChange(next: ProfileMode): Promise<void> {
  if (mode.value === next || inputsDisabled.value) return
  const previous = mode.value
  mode.value = next
  saveError.value = ''
  notice.value = ''

  const record = savedRecord.value
  if (!hasSavedProfile.value || !record) {
    notice.value = '模式已选择；填写昵称并点击「保存并验证签名」后生效。'
    return
  }
  if (record.mode === next) {
    // 切回服务器已确认的模式：不需要额外的签名请求
    return
  }
  submitted.value = true
  if (!formValid.value) {
    notice.value = '资料还有未通过校验的字段；修正后请保存，模式切换才会连同签名一起提交。'
    return
  }
  // 已有保存过的资料：模式属于签名载荷，切换时立即重新签名并保存；失败则回滚。
  const ok = await persistProfile('mode')
  if (!ok) {
    mode.value = previous
  }
}

// ---------- 复制 / 重置 ----------

function selectCode(event: FocusEvent): void {
  const input = event.target as HTMLInputElement | null
  input?.select()
}

async function copyCode(): Promise<void> {
  if (!identityCode.value) return
  try {
    await navigator.clipboard.writeText(identityCode.value)
    copied.value = true
    notice.value = '身份码已复制'
    if (copyTimer) clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      copied.value = false
    }, 2000)
  } catch {
    notice.value = '复制失败，请手动选中身份码复制。'
  }
}

function requestReset(): void {
  saveError.value = ''
  notice.value = ''
  confirmResetVisible.value = true
}

function cancelReset(): void {
  confirmResetVisible.value = false
}

async function confirmReset(): Promise<void> {
  confirmResetVisible.value = false
  if (resetting.value) return
  resetting.value = true
  notice.value = ''
  saveError.value = ''
  try {
    // 先清本机身份、资料缓存和不可导出的私钥，再重新初始化生成全新身份。
    clearIdentity()
    clearProfileRecord()
    await clearProfileKeyPair().catch(() => undefined)
    keyPair.value = null
    publicJwk.value = null
    identityCode.value = ''
    savedRecord.value = null
    clearForm()
    await initialize()
    if (phase.value !== 'fatal') {
      notice.value = '已重置本机身份：生成了新的匿名身份、资料密钥与身份码。旧身份码无法再由本机编辑。'
    }
  } catch (error) {
    phase.value = 'fatal'
    loadError.value = errorMessage(error, '重置本机身份失败')
    setStatus(`重置失败：${loadError.value}`, 'error')
  } finally {
    resetting.value = false
  }
}

onMounted(() => {
  void initialize()
})

onUnmounted(() => {
  if (copyTimer) clearTimeout(copyTimer)
})
</script>

<template>
  <div class="profile-page">
    <header class="card profile-hero">
      <div>
        <h1>我的资料</h1>
        <p class="muted">
          用本机生成的密钥为资料签名，身份特征码只由公钥决定；其他人即使使用相同昵称，也无法冒用你的身份码。
        </p>
      </div>
    </header>

    <p v-if="notice" class="notice-bar" role="status" aria-live="polite">{{ notice }}</p>

    <div v-if="phase === 'loading'" class="card loading-card" role="status" aria-live="polite">
      {{ loadingText }}
    </div>

    <div v-else-if="phase === 'fatal'" class="card">
      <h2>无法使用个人资料</h2>
      <p class="form-error" role="alert">{{ loadError }}</p>
      <div class="actions">
        <button class="btn" type="button" @click="initialize()">重试</button>
      </div>
    </div>

    <div v-else class="profile-grid">
      <section class="card profile-main" aria-labelledby="profile-form-title">
        <h2 id="profile-form-title">编辑资料</h2>
        <p v-if="phase === 'locked'" class="locked-note" role="alert">
          此身份码的资料私钥不在本机（可能清理了浏览器数据），因此无法再编辑资料或切换模式。你仍可以查看身份码，或重置本机身份重新开始。
        </p>
        <p v-else-if="keyStoreWarning" class="warning" role="alert">{{ keyStoreWarning }}</p>

        <form novalidate @submit.prevent="submitProfile">
          <div class="field">
            <label for="profile-display-name">
              显示昵称 <span class="required" aria-hidden="true">*</span>
            </label>
            <input
              id="profile-display-name"
              v-model="displayName"
              type="text"
              :maxlength="limits.displayName"
              autocomplete="nickname"
              placeholder="公开资料发帖/评论时展示的昵称"
              :disabled="inputsDisabled"
              :aria-invalid="showError('displayName') ? 'true' : 'false'"
              aria-describedby="display-name-help display-name-error"
              @blur="touch('displayName')"
            />
            <div class="field-foot">
              <span id="display-name-help" class="hint">
                必填，1–{{ limits.displayName }} 个字符；仅公开资料模式会展示在校园墙。
              </span>
              <span class="counter">{{ fieldLength('displayName') }}/{{ limits.displayName }}</span>
            </div>
            <p v-if="showError('displayName')" id="display-name-error" class="field-error">
              {{ showError('displayName') }}
            </p>
          </div>

          <div class="field-row">
            <div class="field">
              <label for="profile-school">学院</label>
              <input
                id="profile-school"
                v-model="school"
                type="text"
                :maxlength="limits.school"
                placeholder="如：计算机信息工程学院"
                :disabled="inputsDisabled"
                :aria-invalid="showError('school') ? 'true' : 'false'"
                aria-describedby="profile-school-error"
                @blur="touch('school')"
              />
              <p v-if="showError('school')" id="profile-school-error" class="field-error">
                {{ showError('school') }}
              </p>
            </div>
            <div class="field">
              <label for="profile-major">专业</label>
              <input
                id="profile-major"
                v-model="major"
                type="text"
                :maxlength="limits.major"
                placeholder="如：计算机科学与技术"
                :disabled="inputsDisabled"
                :aria-invalid="showError('major') ? 'true' : 'false'"
                aria-describedby="profile-major-error"
                @blur="touch('major')"
              />
              <p v-if="showError('major')" id="profile-major-error" class="field-error">
                {{ showError('major') }}
              </p>
            </div>
            <div class="field">
              <label for="profile-grade">年级</label>
              <input
                id="profile-grade"
                v-model="grade"
                type="text"
                :maxlength="limits.grade"
                placeholder="如：2024 级"
                :disabled="inputsDisabled"
                :aria-invalid="showError('grade') ? 'true' : 'false'"
                aria-describedby="profile-grade-error"
                @blur="touch('grade')"
              />
              <p v-if="showError('grade')" id="profile-grade-error" class="field-error">
                {{ showError('grade') }}
              </p>
            </div>
          </div>

          <div class="field">
            <label for="profile-bio">个人简介</label>
            <textarea
              id="profile-bio"
              v-model="bio"
              rows="3"
              :maxlength="limits.bio"
              placeholder="介绍一下自己（可选）"
              :disabled="inputsDisabled"
              :aria-invalid="showError('bio') ? 'true' : 'false'"
              aria-describedby="profile-bio-help profile-bio-error"
              @blur="touch('bio')"
            ></textarea>
            <div class="field-foot">
              <span id="profile-bio-help" class="hint">可选，最多 {{ limits.bio }} 个字符。</span>
              <span class="counter">{{ fieldLength('bio') }}/{{ limits.bio }}</span>
            </div>
            <p v-if="showError('bio')" id="profile-bio-error" class="field-error">
              {{ showError('bio') }}
            </p>
          </div>

          <fieldset class="mode-fieldset" :disabled="inputsDisabled">
            <legend>校园墙展示模式</legend>
            <label class="mode-option" :class="{ active: mode === 'public' }">
              <input
                type="radio"
                name="profile-mode"
                value="public"
                :checked="mode === 'public'"
                @change="onModeChange('public')"
              />
              <span class="mode-copy">
                <strong>公开资料</strong>
                <small>发帖/评论显示资料昵称，并附带身份码；写操作需本机身份令牌。</small>
              </span>
            </label>
            <label class="mode-option" :class="{ active: mode === 'anonymous' }">
              <input
                type="radio"
                name="profile-mode"
                value="anonymous"
                :checked="mode === 'anonymous'"
                @change="onModeChange('anonymous')"
              />
              <span class="mode-copy">
                <strong>匿名模式</strong>
                <small>继续使用匿名同学昵称，不附带身份码；资料不通过公开接口暴露。</small>
              </span>
            </label>
          </fieldset>
          <p class="hint mode-hint">
            模式也包含在签名载荷中。已有保存过的资料时，切换模式会自动重新签名并保存；失败会回滚到服务器已确认的模式。
          </p>

          <p v-if="saveError" class="form-error" role="alert">{{ saveError }}</p>

          <div class="actions">
            <button class="btn" type="submit" :disabled="!canSubmit">
              {{ saving ? '签名并保存中…' : '保存并验证签名' }}
            </button>
            <span v-if="isDirty && hasSavedProfile" class="dirty-hint" role="status">有未保存的更改</span>
          </div>
        </form>
      </section>

      <aside class="profile-side">
        <section class="card code-card" aria-labelledby="identity-code-title">
          <h2 id="identity-code-title">身份特征码</h2>
          <div class="code-row">
            <input
              class="code-input"
              :value="identityCode"
              type="text"
              readonly
              aria-label="身份特征码"
              spellcheck="false"
              autocomplete="off"
              @focus="selectCode"
            />
            <button
              class="btn btn-ghost copy-btn"
              type="button"
              :disabled="!identityCode"
              @click="copyCode"
            >
              {{ copied ? '已复制' : '复制' }}
            </button>
          </div>
          <p class="hint">
            由本机公钥的 SHA-256 指纹生成，格式为 CM-XXXX-XXXX-XXXX。修改昵称、学院、专业、年级、简介或模式都不会改变它。
          </p>
          <div class="status-banner" :class="`tone-${statusTone}`" role="status" aria-live="polite">
            <span class="status-dot" aria-hidden="true"></span>
            <span>{{ statusText }}</span>
          </div>
          <p v-if="keyStoreWarning" class="warning" role="alert">{{ keyStoreWarning }}</p>
        </section>

        <section class="card security-card" aria-labelledby="security-title">
          <h2 id="security-title">为什么不会被顶替</h2>
          <ul class="security-list">
            <li>
              私钥由浏览器 Web Crypto 在本机生成且不可导出，只保存在本机 IndexedDB，<strong>不会发送到服务器</strong>。
            </li>
            <li>
              服务器用上传的公钥验证每条资料签名，并由公钥重新计算身份码；签名无效或身份码与公钥不匹配都会被拒绝。
            </li>
            <li>
              身份码绑定后，其他公钥或其他匿名身份都不能占用；同一匿名身份也不能更换密钥来改身份码。
            </li>
            <li>公开资料模式的发帖/评论还必须携带本机匿名身份令牌，缺失或错误时服务器返回 401。</li>
          </ul>
        </section>

        <section class="card reset-card" aria-labelledby="reset-title">
          <h2 id="reset-title">清除与重置</h2>
          <p class="hint">
            重置会删除本机的资料私钥、身份码缓存与匿名身份，并生成全新的匿名身份和身份码。服务器上旧的资料与帖子仍保留，但旧身份码无法再由本机编辑，也无法恢复。
          </p>
          <button class="btn btn-danger" type="button" :disabled="resetting" @click="requestReset">
            {{ resetting ? '重置中…' : '重置本机身份' }}
          </button>
        </section>
      </aside>
    </div>

    <div v-if="confirmResetVisible" class="modal-mask" @click.self="cancelReset">
      <div
        class="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="reset-dialog-title"
        aria-describedby="reset-dialog-desc"
      >
        <h3 id="reset-dialog-title">确认重置本机身份？</h3>
        <p id="reset-dialog-desc" class="hint">
          将删除本机的不可导出私钥、身份码缓存和匿名身份，并生成新的身份码。旧身份码与历史帖子不受影响，但本机无法再编辑它们。此操作不可恢复。
        </p>
        <div class="modal-actions">
          <button class="btn btn-ghost" type="button" @click="cancelReset">取消</button>
          <button class="btn btn-danger" type="button" @click="confirmReset">确认重置</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.profile-hero h1 {
  margin: 0 0 6px;
  font-size: 22px;
  color: var(--navy);
}
.profile-hero p {
  margin: 0;
  line-height: 1.6;
}

.notice-bar {
  background: var(--light);
  color: var(--navy);
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 13px;
  margin-bottom: 12px;
}

.loading-card {
  color: var(--gray);
}

.profile-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.45fr) minmax(280px, 0.9fr);
  gap: 16px;
  align-items: start;
}
.profile-main,
.profile-side .card {
  margin-bottom: 0;
}
.profile-side {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

.profile-main h2,
.code-card h2,
.security-card h2,
.reset-card h2 {
  margin: 0 0 12px;
  font-size: 16px;
  color: var(--navy);
}

.field {
  margin-bottom: 14px;
  min-width: 0;
}
.field label {
  display: block;
  font-size: 13px;
  color: var(--navy);
  font-weight: 600;
  margin-bottom: 6px;
}
.field input,
.field textarea {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 9px 11px;
  font-size: 14px;
  font-family: inherit;
  background: #fff;
  color: #262626;
}
.field textarea {
  resize: vertical;
  min-height: 76px;
}
.field input:disabled,
.field textarea:disabled {
  background: var(--pale);
  color: var(--gray);
}
.field input[aria-invalid='true'],
.field textarea[aria-invalid='true'] {
  border-color: #c00000;
}
.required {
  color: #c00000;
}
.field-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}
.field-foot {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  margin-top: 4px;
}
.hint {
  color: var(--gray);
  font-size: 12px;
  line-height: 1.6;
}
.counter {
  color: var(--gray);
  font-size: 12px;
  white-space: nowrap;
}
.field-error,
.form-error {
  color: #c00000;
  font-size: 13px;
  margin: 6px 0 0;
  line-height: 1.5;
}
.field-error {
  margin-top: 4px;
}
.form-error {
  margin: 10px 0 0;
}

.mode-fieldset {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
  margin: 4px 0 8px;
  display: grid;
  gap: 8px;
}
.mode-fieldset legend {
  font-size: 13px;
  font-weight: 600;
  color: var(--navy);
  padding: 0 6px;
}
.mode-option {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  cursor: pointer;
  background: #fff;
}
.mode-option.active {
  border-color: var(--blue);
  background: var(--pale);
}
.mode-option input {
  margin-top: 3px;
  accent-color: var(--blue);
}
.mode-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 13px;
}
.mode-copy strong {
  color: var(--navy);
}
.mode-copy small {
  color: var(--gray);
  line-height: 1.5;
}
.mode-hint {
  margin: 0 0 6px;
}
.locked-note,
.warning {
  border-radius: 8px;
  padding: 9px 12px;
  font-size: 13px;
  line-height: 1.6;
  margin: 0 0 12px;
}
.locked-note {
  background: #fbe5d6;
  color: var(--orange);
}
.warning {
  background: #fff7e6;
  color: #8a5a00;
}

.actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 14px;
}
.dirty-hint {
  color: var(--orange);
  font-size: 12px;
}
.btn-danger {
  background: #b42318;
  color: #fff;
}
.btn-danger:hover:not(:disabled) {
  background: #912018;
}

.code-row {
  display: flex;
  gap: 8px;
  margin-bottom: 8px;
}
.code-input {
  min-width: 0;
  flex: 1;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--pale);
  color: var(--navy);
  font-family: 'Consolas', 'SFMono-Regular', Menlo, monospace;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.04em;
  padding: 9px 10px;
  text-align: center;
}
.copy-btn {
  flex: none;
}
.code-card .hint {
  margin: 0 0 10px;
}
.status-banner {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  border-radius: 8px;
  padding: 9px 11px;
  font-size: 13px;
  line-height: 1.5;
  background: var(--pale);
  color: var(--navy);
  border: 1px solid var(--border);
}
.status-dot {
  flex: none;
  width: 8px;
  height: 8px;
  margin-top: 5px;
  border-radius: 50%;
  background: var(--gray);
}
.status-banner.tone-ok {
  background: #edf7ed;
  border-color: #cde5cc;
  color: #2f6b2f;
}
.status-banner.tone-ok .status-dot {
  background: #3c8c3c;
}
.status-banner.tone-warn {
  background: #fff7e6;
  border-color: #f5dfb5;
  color: #8a5a00;
}
.status-banner.tone-warn .status-dot {
  background: #c55a11;
}
.status-banner.tone-error {
  background: #fdeeee;
  border-color: #f3c7c7;
  color: #a40000;
}
.status-banner.tone-error .status-dot {
  background: #c00000;
}

.security-list {
  margin: 0;
  padding-left: 18px;
  color: var(--gray);
  font-size: 13px;
  line-height: 1.7;
  display: grid;
  gap: 6px;
}
.security-list strong {
  color: var(--navy);
}
.reset-card .hint {
  margin: 0 0 12px;
}

.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 50;
  padding: 16px;
}
.modal {
  background: #fff;
  border-radius: 12px;
  padding: 22px;
  width: min(420px, 100%);
}
.modal h3 {
  margin: 0 0 8px;
  color: var(--navy);
}
.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 16px;
}

@media (max-width: 960px) {
  .profile-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .field-row {
    grid-template-columns: 1fr;
    gap: 0;
  }
  .code-row {
    flex-wrap: wrap;
  }
  .code-input {
    flex-basis: 100%;
    font-size: 16px;
  }
}
</style>
