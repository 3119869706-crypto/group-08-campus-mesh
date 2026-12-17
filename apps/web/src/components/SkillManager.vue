<script setup lang="ts">
import { reactive, ref } from 'vue'
import type { SkillDef } from '../lib/ai/skills'
import {
  createSkill,
  deleteSkill,
  exportSkills,
  importSkills,
  resetSkills,
  skillStore,
  updateSkill
} from '../lib/ai/skill-store'

/**
 * Issue #15：AI 技能库管理。
 * 内置翻译/润色/总结，支持自定义技能（指令模板、适用场景、提示）增删改与 JSON 导入导出。
 */
const showForm = ref(false)
const editingId = ref<string | null>(null)
const importMode = ref<'merge' | 'overwrite'>('merge')
const message = ref('')
const messageKind = ref<'ok' | 'error'>('ok')

const form = reactive({
  label: '',
  hint: '',
  instruction: '',
  placeholder: '',
  scene: '' as '' | 'chat' | 'post'
})

const sceneLabel: Record<string, string> = { chat: '私聊', post: '发帖' }

function say(text: string, kind: 'ok' | 'error' = 'ok') {
  message.value = text
  messageKind.value = kind
}

function startCreate() {
  editingId.value = null
  form.label = ''
  form.hint = ''
  form.instruction = ''
  form.placeholder = ''
  form.scene = ''
  showForm.value = true
}

function startEdit(s: SkillDef) {
  editingId.value = s.id
  form.label = s.label
  form.hint = s.hint
  form.instruction = s.instruction
  form.placeholder = s.placeholder
  form.scene = s.scene ?? ''
  showForm.value = true
}

function save() {
  if (!form.label.trim() || !form.instruction.trim()) {
    say('技能名称和指令模板不能为空', 'error')
    return
  }
  try {
    const payload = {
      label: form.label,
      hint: form.hint,
      instruction: form.instruction,
      placeholder: form.placeholder,
      ...(form.scene ? { scene: form.scene } : {})
    }
    if (editingId.value) {
      updateSkill(editingId.value, payload)
      say(`已更新技能「${form.label.trim()}」`)
    } else {
      createSkill(payload)
      say(`已新增技能「${form.label.trim()}」`)
    }
    showForm.value = false
    editingId.value = null
  } catch (error) {
    say(error instanceof Error ? error.message : '保存失败', 'error')
  }
}

function remove(s: SkillDef) {
  if (!window.confirm(`确定删除技能「${s.label}」吗？`)) return
  if (!deleteSkill(s.id)) {
    say('至少保留 1 个技能', 'error')
    return
  }
  say(`已删除技能「${s.label}」`)
}

function exportJson() {
  const blob = new Blob([exportSkills()], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `campusmesh-skills-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
  say(`已导出 ${skillStore.skills.length} 个技能`)
}

async function onImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const text = await file.text()
    const result = importSkills(text, importMode.value)
    say(`导入完成：新增 ${result.added}，更新 ${result.updated}，当前共 ${result.total} 个`)
  } catch (error) {
    say(error instanceof Error ? error.message : '导入失败', 'error')
  } finally {
    input.value = ''
  }
}

function resetBuiltins() {
  if (!window.confirm('将恢复内置 3 个技能并丢弃自定义技能，确定继续吗？')) return
  resetSkills()
  say('已恢复内置 3 个技能')
}
</script>

<template>
  <div class="card skill-card">
    <div class="skill-head">
      <div>
        <h2>AI 技能库</h2>
        <p class="muted">
          共 <strong>{{ skillStore.skills.length }}</strong> 个技能（最多 50） · 选择后可在下方面板使用
        </p>
      </div>
      <div class="skill-tools">
        <button class="btn primary small" @click="startCreate">＋ 新建技能</button>
        <select v-model="importMode" class="mode-select">
          <option value="merge">合并导入</option>
          <option value="overwrite">覆盖导入</option>
        </select>
        <label class="btn ghost small file-label">
          导入 JSON
          <input type="file" accept=".json,application/json" @change="onImportFile" />
        </label>
        <button class="btn ghost small" @click="exportJson">导出 JSON</button>
        <button class="btn ghost small" @click="resetBuiltins">恢复内置</button>
      </div>
    </div>

    <p v-if="message" class="notice" :class="messageKind">{{ message }}</p>

    <div class="skill-list">
      <div v-for="s in skillStore.skills" :key="s.id" class="skill-item">
        <div class="skill-info">
          <strong>{{ s.label }}</strong>
          <span v-if="s.scene" class="badge">{{ sceneLabel[s.scene] }}</span>
          <span v-if="s.builtin" class="badge muted-badge">内置</span>
          <small>{{ s.hint }}</small>
        </div>
        <div class="skill-actions">
          <button class="link-btn" @click="startEdit(s)">编辑</button>
          <button class="link-btn danger" @click="remove(s)">删除</button>
        </div>
      </div>
    </div>

    <form v-if="showForm" class="skill-form" @submit.prevent="save">
      <h3>{{ editingId ? '编辑技能' : '新建技能' }}</h3>
      <div class="form-grid">
        <label>
          <span>技能名称</span>
          <input v-model="form.label" class="ai-input" maxlength="30" placeholder="例如：面试问答" />
        </label>
        <label>
          <span>适用场景</span>
          <select v-model="form.scene" class="ai-input">
            <option value="">跟随当前场景</option>
            <option value="chat">私聊</option>
            <option value="post">发帖</option>
          </select>
        </label>
        <label class="full">
          <span>按钮说明</span>
          <input v-model="form.hint" class="ai-input" maxlength="80" placeholder="例如：按 STAR 结构优化回答" />
        </label>
        <label class="full">
          <span>指令模板</span>
          <textarea
            v-model="form.instruction"
            class="ai-input prompt-area"
            rows="4"
            maxlength="2000"
            placeholder="告诉模型这个技能要做什么、输出格式与约束…"
          ></textarea>
        </label>
        <label class="full">
          <span>输入框提示</span>
          <input v-model="form.placeholder" class="ai-input" maxlength="100" placeholder="粘贴待处理内容…" />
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
.skill-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.skill-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
  flex-wrap: wrap;
}
.skill-head h2 {
  margin: 0 0 4px;
  font-size: 18px;
}
.skill-head .muted {
  margin: 0;
  font-size: 12px;
  color: var(--gray);
}
.skill-tools {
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
.skill-list {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  max-height: 240px;
  overflow: auto;
}
.skill-item {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 8px;
  display: flex;
  justify-content: space-between;
  gap: 8px;
  align-items: center;
}
.skill-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  font-size: 12px;
}
.skill-info strong {
  font-size: 13px;
  color: var(--navy);
}
.skill-info small {
  color: var(--gray);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.badge {
  font-size: 10px;
  background: var(--pale);
  color: var(--blue);
  border-radius: 999px;
  padding: 1px 6px;
  margin-left: 4px;
}
.muted-badge {
  background: #f2f2f2;
  color: #666;
}
.skill-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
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
.skill-form {
  border-top: 1px solid var(--border);
  padding-top: 12px;
}
.skill-form h3 {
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
  .skill-list,
  .form-grid {
    grid-template-columns: 1fr;
  }
}
</style>
