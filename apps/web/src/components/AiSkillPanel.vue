<script setup lang="ts">
import { computed } from 'vue'
import { SCENES } from '../lib/ai/skills'
import { useAiSkills } from '../composables/useAiSkills'
import { skillStore } from '../lib/ai/skill-store'
import {
  getActivePersona,
  personaStore,
  setActivePersona,
  updatePersona
} from '../lib/ai/personas'

/**
 * Issue #14：可复用 AI 快捷技能面板。
 * 私聊（ChatView）、发帖（WallView/二课）等场景均可嵌入：
 *   <AiSkillPanel scene="chat" @insert="onInsert" />
 * 生成结果只进入草稿，用户点击“插入”才通过 insert 事件回传，绝不自动发送。
 */
const props = withDefaults(
  defineProps<{
    /** 初始场景，默认私聊 */
    scene?: 'chat' | 'post'
    /** 初始待处理文本（如私聊输入框/发帖正文） */
    initialText?: string
    /** 是否显示场景切换（私聊/发帖），嵌入单一入口时可关闭 */
    showSceneSwitch?: boolean
    /** 是否显示高级参数（人设/模型/温度/额外要求） */
    showAdvanced?: boolean
    /** 紧凑模式（嵌入聊天侧栏） */
    compact?: boolean
  }>(),
  { scene: 'chat', initialText: '', showSceneSwitch: true, showAdvanced: true, compact: false }
)

const emit = defineEmits<{
  (e: 'insert', text: string): void
  (e: 'copy', text: string): void
  (e: 'discard'): void
}>()

const ai = useAiSkills()
// 初始场景/文本仅在挂载时应用一次
ai.setScene(props.scene)
if (props.initialText) ai.input.value = props.initialText

const { settings, input, draft, status, errorMessage, usage, copied, isStreaming, canGenerate, hasDraft, skill, scene: currentScene } = ai

// Issue #15：人设/温度以本地人设库为准，面板只负责选择与编辑当前人设。
const activePersona = computed(() => getActivePersona())
const personaId = computed({
  get: () => activePersona.value.id,
  set: (id: string) => {
    setActivePersona(id)
    settings.persona = id
  }
})
const personaTemperature = computed({
  get: () => activePersona.value.temperature,
  set: (value: number) => {
    updatePersona(activePersona.value.id, { temperature: Number(value) })
  }
})

const statusText = computed(() => {
  switch (status.value) {
    case 'streaming':
      return 'AI 正在生成…'
    case 'done':
      return '生成完成，请确认后插入'
    case 'error':
      return '生成失败'
    case 'aborted':
      return '已停止'
    default:
      return ''
  }
})

function onInsert() {
  if (!draft.value) return
  emit('insert', draft.value)
}
async function onCopy() {
  const ok = await ai.copyDraft()
  if (ok) emit('copy', draft.value)
}
function onDiscard() {
  ai.discardDraft()
  emit('discard')
}
</script>

<template>
  <div class="ai-panel" :class="{ compact }">
    <div class="ai-head">
      <h3 class="ai-title">AI 快捷技能</h3>
      <span v-if="statusText" class="ai-status" :class="`st-${status}`">{{ statusText }}</span>
    </div>

    <!-- 场景切换：私聊 / 发帖 -->
    <div v-if="showSceneSwitch" class="seg">
      <button
        v-for="s in SCENES"
        :key="s.id"
        class="seg-btn"
        :class="{ active: settings.lastScene === s.id }"
        @click="ai.setScene(s.id)"
      >
        {{ s.label }}
      </button>
    </div>

    <!-- 技能选择 -->
    <div class="skill-grid">
      <button
        v-for="s in skillStore.skills"
        :key="s.id"
        class="skill-btn"
        :class="{ active: settings.lastSkill === s.id }"
        :title="s.hint"
        @click="ai.setSkill(s.id)"
      >
        <span class="skill-label">{{ s.label }}</span>
        <span class="skill-hint">{{ s.hint }}</span>
      </button>
    </div>

    <!-- 待处理文本 -->
    <label class="field-label" for="ai-input">待处理内容</label>
    <textarea
      id="ai-input"
      v-model="input"
      class="ai-textarea"
      rows="3"
      :placeholder="skill.placeholder"
      :disabled="isStreaming"
    ></textarea>

    <!-- 高级参数 -->
    <details v-if="showAdvanced" class="advanced">
      <summary>技能配置（本地保存）</summary>
      <div class="adv-grid">
        <label class="adv-item">
          <span>当前人设</span>
          <select v-model="personaId" class="ai-input" title="人设可在上方“AI 人设库”中管理">
            <option v-for="p in personaStore.personas" :key="p.id" :value="p.id">
              {{ p.avatar }} {{ p.name }}
            </option>
          </select>
        </label>
        <label class="adv-item">
          <span>模型</span>
          <input v-model="settings.model" class="ai-input" placeholder="留空用服务端默认" />
        </label>
        <label class="adv-item">
          <span>温度 {{ personaTemperature.toFixed(1) }}</span>
          <input v-model.number="personaTemperature" type="range" min="0" max="2" step="0.1" />
        </label>
        <label class="adv-item adv-full">
          <span>额外要求</span>
          <input v-model="settings.extra" class="ai-input" placeholder="例如：更口语化 / 控制在 100 字内" />
        </label>
      </div>
    </details>

    <!-- 操作按钮 -->
    <div class="ai-actions">
      <button class="btn primary" :disabled="!canGenerate" @click="ai.generate()">
        {{ isStreaming ? '生成中…' : `生成${skill.label}` }}
      </button>
      <button v-if="isStreaming" class="btn ghost" @click="ai.stop()">停止</button>
      <button v-if="hasDraft" class="btn ghost" @click="onDiscard">丢弃</button>
    </div>

    <p v-if="errorMessage" class="ai-error">{{ errorMessage }}</p>

    <!-- 结果草稿：必须用户确认 -->
    <div v-if="hasDraft || isStreaming" class="draft-box">
      <div class="draft-head">
        <span>AI 结果（仅自己可见）</span>
        <span v-if="usage" class="usage">
          tokens {{ usage.promptTokens ?? '?' }}/{{ usage.completionTokens ?? '?' }}
        </span>
      </div>
      <p class="draft-text">{{ draft }}<span v-if="isStreaming" class="caret">▍</span></p>
      <div class="draft-actions">
        <button class="btn primary small" :disabled="!hasDraft" @click="onInsert">插入到{{ currentScene.label }}输入框</button>
        <button class="btn ghost small" :disabled="!hasDraft" @click="onCopy">{{ copied ? '已复制 ✓' : '复制' }}</button>
      </div>
      <p class="confirm-note">{{ currentScene.usage }}</p>
    </div>
  </div>
</template>

<style scoped>
.ai-panel {
  border: 1px solid var(--border);
  border-radius: 12px;
  background: #fff;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ai-panel.compact {
  padding: 12px;
  gap: 10px;
}
.ai-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.ai-title {
  margin: 0;
  font-size: 15px;
  color: var(--navy);
}
.ai-status {
  font-size: 12px;
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--light);
  color: var(--blue);
}
.ai-status.st-done {
  background: #e6f4e7;
  color: #3f8f46;
}
.ai-status.st-error {
  background: #fbe5e5;
  color: #c0392b;
}
.ai-status.st-aborted {
  background: var(--light);
  color: var(--gray);
}
.seg {
  display: flex;
  gap: 6px;
  background: var(--pale);
  padding: 4px;
  border-radius: 10px;
}
.seg-btn {
  flex: 1;
  border: 0;
  background: transparent;
  padding: 7px 0;
  border-radius: 8px;
  font-size: 13px;
  color: var(--gray);
  cursor: pointer;
  font-family: inherit;
}
.seg-btn.active {
  background: #fff;
  color: var(--blue);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(31, 56, 100, 0.12);
}
.skill-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.skill-btn {
  border: 1px solid var(--border);
  background: #fff;
  border-radius: 10px;
  padding: 9px 6px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
  align-items: center;
  font-family: inherit;
}
.skill-btn.active {
  border-color: var(--blue);
  background: var(--pale);
}
.skill-label {
  font-size: 14px;
  font-weight: 600;
  color: var(--navy);
}
.skill-hint {
  font-size: 11px;
  color: var(--gray);
  line-height: 1.3;
}
.field-label {
  font-size: 12px;
  color: #4a5568;
}
.ai-textarea,
.ai-input {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 9px 11px;
  font-size: 13px;
  font-family: inherit;
  background: #fff;
  color: #262626;
}
.ai-textarea:focus,
.ai-input:focus {
  outline: none;
  border-color: var(--blue);
}
.advanced summary {
  cursor: pointer;
  font-size: 12px;
  color: var(--blue);
  user-select: none;
}
.adv-grid {
  margin-top: 10px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.adv-item {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  color: #4a5568;
}
.adv-full {
  grid-column: 1 / -1;
}
.ai-actions {
  display: flex;
  gap: 8px;
}
.btn {
  border: 0;
  border-radius: 8px;
  padding: 9px 16px;
  font-size: 13px;
  cursor: pointer;
  font-family: inherit;
}
.btn.primary {
  background: var(--blue);
  color: #fff;
  flex: 1;
}
.btn.primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn.ghost {
  background: #fff;
  border: 1px solid var(--border);
  color: var(--gray);
}
.btn.small {
  padding: 7px 12px;
  font-size: 12px;
}
.ai-error {
  margin: 0;
  color: #c0392b;
  font-size: 12px;
}
.draft-box {
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--pale);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.draft-head {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--navy);
  font-weight: 600;
}
.usage {
  font-weight: 400;
  color: var(--gray);
}
.draft-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
  color: #2d3748;
  max-height: 220px;
  overflow-y: auto;
}
.caret {
  animation: blink 1s steps(1) infinite;
  color: var(--blue);
}
@keyframes blink {
  50% {
    opacity: 0;
  }
}
.draft-actions {
  display: flex;
  gap: 8px;
}
.confirm-note {
  margin: 0;
  font-size: 11px;
  color: var(--gray);
  line-height: 1.6;
}
</style>
