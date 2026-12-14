<script setup lang="ts">
import { ref } from 'vue'
import AiSkillPanel from '../components/AiSkillPanel.vue'
import PersonaManager from '../components/PersonaManager.vue'
import SkillManager from '../components/SkillManager.vue'

/**
 * Issue #14：AI 快捷技能工作台（翻译 / 润色 / 总结）。
 * - 技能模板、参数与配置保存在浏览器本地（localStorage），刷新不丢失。
 * - 生成结果先进入草稿，用户点击“插入”才进入对应场景的待发送框，绝不自动发送。
 * - 私聊 / 发帖两个场景共用同一个 AiSkillPanel，验证组件可复用；
 *   后续 ChatView（#12）与发帖入口（#7/#8）可直接嵌入 <AiSkillPanel scene="..." />。
 */
const chatDraft = ref('')
const postDraft = ref('')
const toast = ref('')
let toastTimer: number | null = null

function showToast(text: string) {
  toast.value = text
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toast.value = ''), 2200)
}

function onInsertChat(text: string) {
  chatDraft.value = chatDraft.value ? `${chatDraft.value}\n${text}` : text
  showToast('已插入私聊草稿，确认后手动发送')
}
function onInsertPost(text: string) {
  postDraft.value = postDraft.value ? `${postDraft.value}\n${text}` : text
  showToast('已插入发帖正文，确认后手动发布')
}
function onCopy() {
  showToast('已复制到剪贴板，可粘贴到对应输入框')
}
</script>

<template>
  <section class="ai-workbench">
    <div class="card">
      <h1>AI 快捷技能</h1>
      <p class="muted">
        翻译 / 润色 / 总结三个技能，私聊与发帖场景复用。AI 结果仅自己可见，
        <strong>需你确认后才会插入或发送</strong>；技能配置保存在本机浏览器，刷新不丢失。
      </p>
      <p class="muted">
        接口：<code>POST /api/v1/ai/chat</code>（#13，SSE 流式）。未配置服务端 Key 时会返回 503，
        请在服务端 <code>.env</code> 配置 OpenAI 兼容 Key 后联调。
      </p>
    </div>

    <SkillManager />

    <PersonaManager />

    <div class="work-grid">
      <!-- 私聊场景 -->
      <div class="scene-col">
        <div class="card scene-card">
          <h2>私聊场景</h2>
          <AiSkillPanel scene="chat" :show-scene-switch="false" @insert="onInsertChat" @copy="onCopy" />
        </div>
        <div class="card">
          <h2>私聊待发送草稿</h2>
          <textarea v-model="chatDraft" class="draft-area" rows="5" placeholder="AI 结果插入到这里，可继续编辑，再到私聊窗口发送…"></textarea>
          <p class="muted">草稿仅保存在当前页面，发送动作在私聊会话（#12）中完成。</p>
        </div>
      </div>

      <!-- 发帖场景 -->
      <div class="scene-col">
        <div class="card scene-card">
          <h2>发帖场景</h2>
          <AiSkillPanel scene="post" :show-scene-switch="false" @insert="onInsertPost" @copy="onCopy" />
        </div>
        <div class="card">
          <h2>发帖正文草稿</h2>
          <textarea v-model="postDraft" class="draft-area" rows="5" placeholder="AI 结果插入到这里，可继续编辑，再到校园墙发布…"></textarea>
          <p class="muted">草稿仅保存在当前页面，发布动作在校园墙（#7/#8）中完成。</p>
        </div>
      </div>
    </div>

    <div v-if="toast" class="toast">{{ toast }}</div>
  </section>
</template>

<style scoped>
.ai-workbench {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.work-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  align-items: start;
}
.scene-col {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.scene-card h2 {
  font-size: 16px;
  margin-bottom: 12px;
}
.draft-area {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
  font-size: 14px;
  font-family: inherit;
  resize: vertical;
  background: #fbfcfe;
}
.draft-area:focus {
  outline: none;
  border-color: var(--blue);
}
.toast {
  position: fixed;
  left: 50%;
  bottom: 32px;
  transform: translateX(-50%);
  background: var(--navy);
  color: #fff;
  padding: 10px 20px;
  border-radius: 999px;
  font-size: 13px;
  box-shadow: 0 6px 20px rgba(31, 56, 100, 0.25);
  z-index: 50;
}
code {
  background: var(--pale);
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 12px;
}
@media (max-width: 900px) {
  .work-grid {
    grid-template-columns: 1fr;
  }
}
</style>
