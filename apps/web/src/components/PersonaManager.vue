<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import type { AiPersona } from '../lib/ai/personas'
import {
  createPersona,
  deletePersona,
  exportPersonas,
  importPersonas,
  personaStore,
  resetPersonas,
  setActivePersona,
  setDefaultPersona,
  updatePersona
} from '../lib/ai/personas'

/**
 * Issue #15：AI 人设库管理。
 * 支持新增/编辑/删除、切换默认与当前人设、JSON 导入导出（合并/覆盖）。
 * 数据只保存在本机浏览器；导入/导出结构带 version 字段。
 */
const editingId = ref<string | null>(null)
const showForm = ref(false)
const importMode = ref<'merge' | 'overwrite'>('merge')
const message = ref('')
const messageKind = ref<'ok' | 'error'>('ok')
const fileInput = ref<HTMLInputElement | null>(null)

const form = reactive({
  name: '',
  avatar: '🙂',
  systemPrompt: '',
  temperature: 0.7
})

const defaultPersona = computed(
  () => personaStore.personas.find((p) => p.id === personaStore.defaultId) ?? personaStore.personas[0]
)

function say(text: string, kind: 'ok' | 'error' = 'ok') {
  message.value = text
  messageKind.value = kind
}

function startCreate() {
  editingId.value = null
  form.name = ''
  form.avatar = '🙂'
  form.systemPrompt = ''
  form.temperature = 0.7
  showForm.value = true
}

function startEdit(p: AiPersona) {
  editingId.value = p.id
  form.name = p.name
  form.avatar = p.avatar
  form.systemPrompt = p.systemPrompt
  form.temperature = p.temperature
  showForm.value = true
}

function save() {
  if (!form.name.trim() || !form.systemPrompt.trim()) {
    say('人设名称和提示词不能为空', 'error')
    return
  }
  try {
    if (editingId.value) {
      updatePersona(editingId.value, {
        name: form.name,
        avatar: form.avatar,
        systemPrompt: form.systemPrompt,
        temperature: form.temperature
      })
      say(`已更新「${form.name.trim()}」`)
    } else {
      createPersona({
        name: form.name,
        avatar: form.avatar,
        systemPrompt: form.systemPrompt,
        temperature: form.temperature
      })
      say(`已新增「${form.name.trim()}」`)
    }
    showForm.value = false
    editingId.value = null
  } catch (error) {
    say(error instanceof Error ? error.message : '保存失败', 'error')
  }
}

function remove(p: AiPersona) {
  if (!window.confirm(`确定删除人设「${p.name}」吗？`)) return
  const wasDefault = p.id === personaStore.defaultId
  if (!deletePersona(p.id)) {
    say('至少保留 1 个人设', 'error')
    return
  }
  say(wasDefault ? `已删除「${p.name}」，默认人设自动切换为「${getDefaultName()}」` : `已删除「${p.name}」`)
}

function getDefaultName(): string {
  return personaStore.personas.find((p) => p.id === personaStore.defaultId)?.name ?? '—'
}

function select(p: AiPersona) {
  setActivePersona(p.id)
  say(`当前人设：${p.avatar} ${p.name}`)
}

function makeDefault(p: AiPersona) {
  setDefaultPersona(p.id)
  say(`默认人设已切换为「${p.name}」`)
}

function exportJson() {
  const blob = new Blob([exportPersonas()], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `campusmesh-personas-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
  say(`已导出 ${personaStore.personas.length} 个人设`)
}

async function onImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const text = await file.text()
    const result = importPersonas(text, importMode.value)
    say(`导入完成：新增 ${result.added}，更新 ${result.updated}，当前共 ${result.total} 个`)
  } catch (error) {
    say(error instanceof Error ? error.message : '导入失败', 'error')
  } finally {
    if (fileInput.value) fileInput.value.value = ''
  }
}

function resetBuiltins() {
  if (!window.confirm('将恢复内置 10 个人设并丢弃自定义人设，确定继续吗？')) return
  resetPersonas()
  say('已恢复内置 10 个人设')
}

function summary(text: string): string {
  return text.length > 48 ? `${text.slice(0, 48)}…` : text
}
</script>

<template>
  <div class="card persona-card">
    <div class="persona-head">
      <div>
        <h2>AI 人设库</h2>
        <p class="muted">
          共 <strong>{{ personaStore.personas.length }}</strong> 个人设（最多 50） ·
          默认：{{ defaultPersona?.avatar }} {{ defaultPersona?.name }} ·
          当前：{{ personaStore.personas.find((p) => p.id === personaStore.activeId)?.name ?? '—' }}
        </p>
      </div>
      <div class="persona-tools">
        <button class="btn primary small" @click="startCreate">＋ 新建人设</button>
        <select v-model="importMode" class="mode-select" title="JSON 导入方式">
          <option value="merge">合并导入</option>
          <option value="overwrite">覆盖导入</option>
        </select>
        <label class="btn ghost small file-label">
          导入 JSON
          <input ref="fileInput" type="file" accept=".json,application/json" @change="onImportFile" />
        </label>
        <button class="btn ghost small" @click="exportJson">导出 JSON</button>
        <button class="btn ghost small" @click="resetBuiltins">恢复内置</button>
      </div>
    </div>

    <p v-if="message" class="notice" :class="messageKind">{{ message }}</p>

    <div class="persona-list">
      <div
        v-for="p in personaStore.personas"
        :key="p.id"
        class="persona-item"
        :class="{ active: p.id === personaStore.activeId }"
      >
        <button class="persona-main" type="button" @click="select(p)">
          <span class="avatar">{{ p.avatar }}</span>
          <span class="persona-text">
            <span class="persona-name">
              {{ p.name }}
              <span v-if="p.id === personaStore.defaultId" class="badge">默认</span>
              <span v-if="p.id === personaStore.activeId" class="badge current">当前</span>
            </span>
            <span class="persona-prompt">{{ summary(p.systemPrompt) }}</span>
          </span>
        </button>
        <div class="persona-actions">
          <button class="link-btn" @click="makeDefault(p)">设为默认</button>
          <button class="link-btn" @click="startEdit(p)">编辑</button>
          <button class="link-btn danger" @click="remove(p)">删除</button>
        </div>
      </div>
    </div>

    <form v-if="showForm" class="persona-form" @submit.prevent="save">
      <h3>{{ editingId ? '编辑人设' : '新建人设' }}</h3>
      <div class="form-grid">
        <label>
          <span>名称</span>
          <input v-model="form.name" class="ai-input" maxlength="30" placeholder="例如：论文导师" />
        </label>
        <label>
          <span>头像</span>
          <input v-model="form.avatar" class="ai-input" maxlength="8" placeholder="🙂" />
        </label>
        <label class="full">
          <span>提示词</span>
          <textarea
            v-model="form.systemPrompt"
            class="ai-input prompt-area"
            rows="4"
            maxlength="2000"
            placeholder="描述这个人设的身份、语气、回答原则…"
          ></textarea>
        </label>
        <label class="full">
          <span>温度 {{ form.temperature.toFixed(1) }}</span>
          <input v-model.number="form.temperature" type="range" min="0" max="2" step="0.1" />
        </label>
      </div>
      <div class="form-actions">
        <button class="btn primary small" type="submit">保存</button>
        <button class="btn ghost small" type="button" @click="showForm = false">取消</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.persona-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.persona-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
  flex-wrap: wrap;
}
.persona-head h2 {
  margin: 0 0 4px;
  font-size: 18px;
}
.persona-head .muted {
  margin: 0;
  font-size: 12px;
  color: var(--gray);
}
.persona-tools {
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
}
.mode-select {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 5px 8px;
  font-size: 12px;
  background: #fff;
}
.file-label {
  position: relative;
  overflow: hidden;
  cursor: pointer;
}
.file-label input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
  width: 100%;
}
.notice {
  margin: 0;
  padding: 7px 12px;
  border-radius: 8px;
  font-size: 12px;
  background: var(--pale);
  color: var(--navy);
}
.notice.error {
  background: #fdecea;
  color: #b42318;
}
.persona-list {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  max-height: 280px;
  overflow: auto;
}
.persona-item {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  background: #fff;
}
.persona-item.active {
  border-color: var(--blue);
  box-shadow: 0 0 0 2px rgba(46, 117, 182, 0.12);
}
.persona-main {
  border: none;
  background: transparent;
  display: flex;
  gap: 8px;
  text-align: left;
  cursor: pointer;
  padding: 0;
  color: inherit;
}
.avatar {
  font-size: 22px;
  line-height: 1;
}
.persona-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.persona-name {
  font-weight: 600;
  font-size: 13px;
  color: var(--navy);
}
.badge {
  font-size: 10px;
  font-weight: 500;
  background: var(--pale);
  color: var(--blue);
  border-radius: 999px;
  padding: 1px 6px;
  margin-left: 4px;
}
.badge.current {
  background: #e7f6ec;
  color: #1a7f37;
}
.persona-prompt {
  font-size: 11px;
  color: var(--gray);
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.persona-actions {
  display: flex;
  gap: 10px;
  font-size: 11px;
}
.link-btn {
  border: none;
  background: transparent;
  color: var(--blue);
  cursor: pointer;
  padding: 0;
  font-size: 11px;
}
.link-btn.danger {
  color: #b42318;
}
.persona-form {
  border-top: 1px solid var(--border);
  padding-top: 12px;
}
.persona-form h3 {
  margin: 0 0 8px;
  font-size: 14px;
}
.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.form-grid label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--gray);
}
.form-grid .full {
  grid-column: 1 / -1;
}
.prompt-area {
  width: 100%;
  resize: vertical;
  font-family: inherit;
}
.form-actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}
@media (max-width: 760px) {
  .persona-list {
    grid-template-columns: 1fr;
  }
  .form-grid {
    grid-template-columns: 1fr;
  }
}
</style>
