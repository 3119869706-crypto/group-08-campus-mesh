import { computed, reactive, ref, watch } from 'vue'
import type { AiChatRequest } from '@campusmesh/shared'
import { streamAiChat, AiClientError } from '../lib/ai/ai-client'
import { loadAiSettings, saveAiSettings } from '../lib/ai/ai-settings'
import { buildSkillMessages, getScene, type SceneId, type SkillId } from '../lib/ai/skills'
import { getDefaultSkill, getSkillById } from '../lib/ai/skill-store'
import { getActivePersona } from '../lib/ai/personas'

/**
 * Issue #14：AI 快捷技能的可复用状态与动作。
 * 组件（AiSkillPanel / AiView / 后续私聊与发帖入口）共用本 composable，
 * 保证“生成 → 草稿 → 用户确认 → 才进入发送框”的一致流程。
 */

export type AiRunStatus = 'idle' | 'streaming' | 'done' | 'error' | 'aborted'

export function useAiSkills() {
  const settings = reactive(loadAiSettings())

  const input = ref('')
  const draft = ref('')
  const status = ref<AiRunStatus>('idle')
  const errorMessage = ref('')
  const usage = ref<{ promptTokens?: number; completionTokens?: number } | null>(null)
  const copied = ref(false)

  let abortController: AbortController | null = null

  const skill = computed(() => getSkillById(settings.lastSkill) ?? getDefaultSkill())
  const scene = computed(() => getScene(skill.value.scene ?? settings.lastScene))
  const isStreaming = computed(() => status.value === 'streaming')
  const canGenerate = computed(() => input.value.trim().length > 0 && !isStreaming.value)
  const hasDraft = computed(() => draft.value.trim().length > 0)

  // 任意配置变化即持久化（刷新不丢失）
  watch(
    settings,
    value => saveAiSettings({ ...value }),
    { deep: true }
  )

  function setSkill(id: SkillId) {
    settings.lastSkill = id
  }
  function setScene(id: SceneId) {
    settings.lastScene = id
  }

  function buildRequest(): AiChatRequest {
    const persona = getActivePersona()
    return {
      messages: buildSkillMessages({
        skill: skill.value.id,
        skillDef: skill.value,
        scene: skill.value.scene ?? settings.lastScene,
        input: input.value,
        persona: persona.name,
        personaPrompt: persona.systemPrompt,
        extra: settings.extra
      }),
      persona: persona.id,
      personaPrompt: persona.systemPrompt,
      model: settings.model || undefined,
      temperature: persona.temperature,
      stream: true
    }
  }

  async function generate() {
    if (!canGenerate.value) return
    errorMessage.value = ''
    draft.value = ''
    usage.value = null
    copied.value = false
    status.value = 'streaming'

    abortController?.abort()
    abortController = new AbortController()

    try {
      await streamAiChat(
        buildRequest(),
        {
          onDelta: chunk => {
            draft.value += chunk
          },
          onDone: u => {
            usage.value = u ?? null
          },
          onError: (_code, message) => {
            errorMessage.value = message
          }
        },
        { signal: abortController.signal }
      )
      status.value = draft.value ? 'done' : 'error'
      if (!draft.value && !errorMessage.value) {
        errorMessage.value = 'AI 未返回内容，请稍后重试或更换技能。'
        status.value = 'error'
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        status.value = 'aborted'
      } else if (err instanceof AiClientError) {
        errorMessage.value = err.message
        status.value = 'error'
      } else {
        errorMessage.value = err instanceof Error ? err.message : '生成失败，请重试。'
        status.value = 'error'
      }
    } finally {
      abortController = null
    }
  }

  function stop() {
    abortController?.abort()
    abortController = null
  }

  /** 丢弃草稿（不发送） */
  function discardDraft() {
    draft.value = ''
    status.value = 'idle'
    errorMessage.value = ''
    usage.value = null
  }

  /** 复制草稿到剪贴板（用于粘贴到私聊/发帖输入框，仍需用户手动发送） */
  async function copyDraft(): Promise<boolean> {
    if (!draft.value) return false
    try {
      await navigator.clipboard.writeText(draft.value)
      copied.value = true
      window.setTimeout(() => (copied.value = false), 1800)
      return true
    } catch {
      // 剪贴板权限受限时降级为选中文本，由用户手动复制
      return false
    }
  }

  /** 清空输入与草稿 */
  function reset() {
    stop()
    input.value = ''
    discardDraft()
  }

  return {
    // state
    settings,
    input,
    draft,
    status,
    errorMessage,
    usage,
    copied,
    // computed
    skill,
    scene,
    isStreaming,
    canGenerate,
    hasDraft,
    // actions
    setSkill,
    setScene,
    generate,
    stop,
    discardDraft,
    copyDraft,
    reset
  }
}

export type UseAiSkillsReturn = ReturnType<typeof useAiSkills>
