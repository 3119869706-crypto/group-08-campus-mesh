<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useChatRoom } from '../composables/useChatRoom'
import { useNow } from '../composables/useNow'
import { canRecall, RECALLED_TEXT } from '../lib/chat/message-envelope'

/**
 * Issue #11 + #12：P2P 私聊。
 * 左栏：本地会话列表（IndexedDB 历史）；右栏：创建/加入表单、实时聊天或历史只读。
 * 完整会话列表 / IndexedDB 持久化 / 断线补发 / 失败重试在 #12 落地。
 */
const {
  phase,
  roomId,
  passcode,
  peerId,
  connKind,
  signalingStatus,
  messages,
  input,
  errorMessage,
  iceConfig,
  conversationViews,
  activeConversationId,
  viewingHistory,
  inRoom,
  canSend,
  loadConversations,
  createRoom,
  joinRoom,
  sendMessage,
  retryMessage,
  recallMessage,
  openConversation,
  backToForm,
  leaveRoom
} = useChatRoom()

const joinRoomId = ref('')
const joinPasscode = ref('')
const listEl = ref<HTMLElement | null>(null)
/** 让“撤回”按钮在超过 2 分钟窗口后自动消失 */
const now = useNow(1000)

const badge = computed(() => {
  switch (connKind.value) {
    case 'direct':
      return { cls: 'badge-direct', text: '直连 · 加密' }
    case 'relay':
      return { cls: 'badge-relay', text: '中继 · 加密（TURN）' }
    case 'reconnecting':
      return { cls: 'badge-reconnecting', text: '重连中…' }
    case 'offline':
      return { cls: 'badge-offline', text: '连接中断' }
    default:
      return { cls: 'badge-connecting', text: '连接建立中…' }
  }
})

const phaseHint = computed(() => {
  switch (phase.value) {
    case 'creating':
      return '正在创建房间…'
    case 'waiting':
      return '房间已创建，把房间号和口令发给对方，等待加入…'
    case 'joining':
      return '正在加入房间…'
    case 'connected':
      return peerId.value ? '已与对端建立 DataChannel' : '已加入房间，等待对端…'
    default:
      return ''
  }
})

function onJoin() {
  void joinRoom(joinRoomId.value, joinPasscode.value)
}
function onSend() {
  void sendMessage(input.value)
}
function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    onSend()
  }
}
function scrollBottom() {
  nextTick(() => {
    if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight
  })
}
watch(messages, scrollBottom, { deep: true })

onMounted(() => {
  void loadConversations()
})
</script>

<template>
  <section class="chat-page">
    <!-- 左栏：会话列表 -->
    <aside class="panel conv-panel">
      <div class="conv-head">
        <h3 class="panel-title">私聊会话</h3>
        <button class="btn primary small" @click="backToForm">＋ 新建/加入</button>
      </div>
      <ul class="conv-list">
        <li
          v-for="c in conversationViews"
          :key="c.id"
          class="conv-item"
          :class="{ active: c.id === activeConversationId }"
          @click="openConversation(c)"
        >
          <span class="mini-avatar">匿</span>
          <span class="conv-meta">
            <span class="conv-top">
              <span class="conv-name">房间 {{ c.id }}</span>
              <span class="conv-time">{{ c.timeLabel }}</span>
            </span>
            <span class="conv-preview">{{ c.preview }}</span>
            <span class="conv-dot" :class="`dot-${c.connection}`"></span>
          </span>
        </li>
        <li v-if="conversationViews.length === 0" class="conv-empty">
          暂无历史会话，创建或加入房间后消息会保存在本机。
        </li>
      </ul>
    </aside>

    <!-- 右栏 -->
    <section class="panel main-panel">
      <!-- 未进入房间且非历史只读：创建 / 加入表单 -->
      <div v-if="!inRoom && !viewingHistory" class="join-card">
        <h1>P2P 私聊（WebRTC）</h1>
        <p class="muted">
          消息经 WebRTC DataChannel 点对点加密传输，服务端只转发 SDP/ICE，不接触消息内容。
          同一局域网通常直连；严格 NAT 下由 TURN 中继（需服务端配置 TURN）。
        </p>

        <div class="join-grid">
          <div class="join-col">
            <h2>创建房间</h2>
            <p class="muted">创建后获得 6 位房间号与 4 位口令，发给对方加入。</p>
            <button class="btn primary" :disabled="phase === 'creating'" @click="createRoom">
              {{ phase === 'creating' ? '创建中…' : '创建房间' }}
            </button>
          </div>

          <div class="join-col">
            <h2>加入房间</h2>
            <label class="field">
              <span>房间号</span>
              <input v-model="joinRoomId" class="text-input" maxlength="6" placeholder="6 位数字" />
            </label>
            <label class="field">
              <span>口令</span>
              <input v-model="joinPasscode" class="text-input" maxlength="4" placeholder="4 位数字" />
            </label>
            <button class="btn primary" :disabled="phase === 'joining'" @click="onJoin">
              {{ phase === 'joining' ? '加入中…' : '加入房间' }}
            </button>
          </div>
        </div>

        <p v-if="errorMessage" class="error">{{ errorMessage }}</p>
        <p class="muted ice-note">
          ICE 配置：{{ iceConfig?.turnConfigured ? '已启用 TURN 中继' : '仅公共 STUN（本机/局域网可直连）' }}
          ；信令状态：{{ signalingStatus }}
        </p>
      </div>

      <!-- 历史只读视图（选中会话但未进入实时房间） -->
      <div v-else-if="!inRoom && viewingHistory" class="room-card">
        <header class="room-header">
          <div class="room-meta">
            <h2>房间 {{ roomId }}（本地历史）</h2>
            <span class="muted">口令 {{ passcode || '—' }} · 历史消息仅保存在本机</span>
          </div>
          <button class="btn ghost" @click="backToForm">返回</button>
        </header>
        <div ref="listEl" class="msg-list">
          <div v-for="m in messages" :key="m.id" class="bubble-row" :class="m.self ? 'is-self' : 'is-peer'">
            <div
              class="bubble"
              :class="m.recalled ? 'recalled-bubble' : m.self ? 'self-bubble' : 'peer-bubble'"
            >
              <p class="bubble-text" :class="{ 'recalled-text': m.recalled }">
                {{ m.recalled ? RECALLED_TEXT : m.text }}
              </p>
            </div>
          </div>
          <p v-if="messages.length === 0" class="muted empty-hint">该会话暂无本地消息。</p>
        </div>
        <div class="history-foot">
          <button class="btn primary" @click="joinRoom(roomId, passcode)">重新加入房间继续聊天</button>
        </div>
      </div>

      <!-- 实时房间聊天 -->
      <div v-else class="room-card">
        <header class="room-header">
          <div class="room-meta">
            <h2>房间 {{ roomId }}</h2>
            <span class="muted">口令 {{ passcode }} · 对端 {{ peerId ? peerId.slice(0, 8) : '等待中' }}</span>
          </div>
          <span class="conn-badge" :class="badge.cls"><i class="dot"></i>{{ badge.text }}</span>
          <button class="btn ghost" @click="leaveRoom">离开</button>
        </header>

        <p v-if="phaseHint" class="phase-hint">{{ phaseHint }}</p>
        <p v-if="errorMessage" class="error">{{ errorMessage }}</p>

        <div ref="listEl" class="msg-list">
          <div v-for="m in messages" :key="m.id" class="bubble-row" :class="m.self ? 'is-self' : 'is-peer'">
            <div
              class="bubble"
              :class="m.recalled ? 'recalled-bubble' : m.self ? 'self-bubble' : 'peer-bubble'"
            >
              <p class="bubble-text" :class="{ 'recalled-text': m.recalled }">
                {{ m.recalled ? RECALLED_TEXT : m.text }}
              </p>
              <template v-if="!m.recalled">
                <button v-if="m.status === 'failed'" class="retry-btn" @click="retryMessage(m)">
                  发送失败，点击重试
                </button>
                <span v-else-if="m.self && m.status === 'sending'" class="bubble-status">发送中…</span>
                <span v-else-if="m.self && m.status === 'sent'" class="bubble-status sent">已送达</span>
                <button v-if="canRecall(m, now)" class="recall-btn" @click="recallMessage(m)">撤回</button>
              </template>
            </div>
          </div>
          <p v-if="messages.length === 0" class="muted empty-hint">暂无消息，连接建立后即可互发文本。</p>
        </div>

        <div class="input-area">
          <textarea
            v-model="input"
            class="msg-input"
            rows="2"
            placeholder="输入消息，Enter 发送 · Shift+Enter 换行"
            :disabled="!canSend"
            @keydown="onKeydown"
          ></textarea>
          <button class="btn primary send-btn" :disabled="!input.trim() || !canSend" @click="onSend">发送</button>
        </div>
        <p v-if="!canSend" class="muted input-hint">DataChannel 尚未就绪，连接建立后可发送；断线会自动重连，恢复后自动补发。</p>
      </div>
    </section>
  </section>
</template>

<style scoped>
.chat-page {
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
.panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 18px;
  display: flex;
  flex-direction: column;
  min-height: 560px;
}
.conv-panel {
  padding: 16px;
  max-height: calc(100vh - 140px);
}
.conv-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}
.panel-title {
  margin: 0;
  font-size: 16px;
  color: var(--navy);
}
.btn.small {
  padding: 6px 10px;
  font-size: 12px;
}
.conv-list {
  list-style: none;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.conv-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px;
  border-radius: 10px;
  border: 1px solid transparent;
  cursor: pointer;
}
.conv-item:hover {
  background: var(--pale);
}
.conv-item.active {
  background: var(--pale);
  border-color: var(--border);
}
.mini-avatar {
  width: 36px;
  height: 36px;
  flex: 0 0 36px;
  border-radius: 50%;
  background: var(--pale);
  border: 1px solid var(--border);
  color: var(--navy);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
}
.conv-meta {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1;
}
.conv-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.conv-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--navy);
}
.conv-time {
  font-size: 11px;
  color: #8a94a6;
  flex: 0 0 auto;
}
.conv-preview {
  font-size: 12px;
  color: #6b7a90;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.conv-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: 0 0 8px;
  align-self: flex-start;
  margin-top: 4px;
  background: #c2cad6;
}
.dot-direct { background: #3f8f46; }
.dot-relay { background: var(--orange); }
.dot-reconnecting { background: var(--orange); }
.dot-offline { background: #c0392b; }
.dot-connecting { background: var(--blue); }
.conv-empty {
  font-size: 13px;
  color: #8a94a6;
  line-height: 1.7;
  padding: 12px 6px;
}
.main-panel {
  padding: 0;
  overflow: hidden;
}
.join-card {
  padding: 26px;
}
.join-card h1 {
  margin: 0 0 10px;
  font-size: 26px;
  color: var(--navy);
}
.join-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  margin: 18px 0;
}
.join-col {
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: var(--pale);
}
.join-col h2 {
  margin: 0;
  font-size: 16px;
  color: var(--navy);
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: #4a5568;
}
.text-input {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 15px;
  font-family: inherit;
}
.text-input:focus {
  outline: none;
  border-color: var(--blue);
}
.btn.primary {
  background: var(--blue);
  color: #fff;
  border: 0;
  border-radius: 8px;
  padding: 10px 16px;
  font-size: 14px;
  cursor: pointer;
  font-family: inherit;
}
.btn.primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn.ghost {
  background: #fff;
  border: 1px solid var(--border);
  color: var(--gray);
  border-radius: 8px;
  padding: 8px 14px;
  cursor: pointer;
  font-family: inherit;
}
.ice-note {
  margin-top: 8px;
}
.room-card {
  display: flex;
  flex-direction: column;
  min-height: 560px;
}
.room-header {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 22px;
  border-bottom: 1px solid var(--border);
}
.room-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.room-meta h2 {
  margin: 0;
  font-size: 17px;
  color: var(--navy);
}
.conn-badge {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  padding: 6px 12px;
  border-radius: 999px;
}
.conn-badge .dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
}
.badge-direct { background: #e6f4e7; color: #3f8f46; }
.badge-relay { background: #fdf0e3; color: var(--orange); }
.badge-connecting { background: var(--light); color: var(--blue); }
.badge-reconnecting { background: #fdf0e3; color: var(--orange); }
.badge-offline { background: #fbe5e5; color: #c0392b; }
.phase-hint {
  margin: 0;
  padding: 10px 22px 0;
  font-size: 13px;
  color: var(--blue);
}
.msg-list {
  flex: 1;
  overflow-y: auto;
  padding: 20px 22px;
  background: #fbfcfe;
  min-height: 320px;
}
.bubble-row {
  display: flex;
  margin-bottom: 12px;
}
.bubble-row.is-peer { justify-content: flex-start; }
.bubble-row.is-self { justify-content: flex-end; }
.bubble {
  max-width: 72%;
  padding: 10px 15px;
  border-radius: 12px;
}
.peer-bubble {
  background: #d9e8f8;
  border-bottom-left-radius: 4px;
}
.self-bubble {
  background: #d9efd2;
  border-bottom-right-radius: 4px;
}
.bubble-text {
  margin: 0;
  font-size: 14px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}
.recalled-bubble {
  background: #eef1f5;
}
.recalled-text {
  color: #8a94a6;
  font-style: italic;
}
.recall-btn {
  display: inline-block;
  margin-top: 4px;
  border: 0;
  background: transparent;
  color: #6b7a90;
  font-size: 12px;
  cursor: pointer;
  padding: 0;
  font-family: inherit;
}
.recall-btn:hover {
  color: #c0392b;
}
.bubble-status {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  color: #6b7a90;
}
.bubble-status.sent { color: #3f8f46; }
.retry-btn {
  margin-top: 6px;
  border: 0;
  background: transparent;
  color: #c0392b;
  font-size: 12px;
  cursor: pointer;
  padding: 0;
  font-family: inherit;
}
.empty-hint {
  text-align: center;
  margin-top: 40px;
}
.input-area {
  display: flex;
  gap: 12px;
  padding: 14px 22px 6px;
  align-items: stretch;
}
.msg-input {
  flex: 1;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 14px;
  font-family: inherit;
  resize: none;
}
.msg-input:focus {
  outline: none;
  border-color: var(--blue);
}
.send-btn { width: 96px; }
.input-hint {
  margin: 0;
  padding: 0 22px 14px;
  font-size: 12px;
}
.history-foot {
  padding: 14px 22px 20px;
  display: flex;
  justify-content: flex-end;
}
@media (max-width: 860px) {
  .chat-page { grid-template-columns: 1fr; }
  .conv-panel { max-height: 260px; }
  .join-grid { grid-template-columns: 1fr; }
}
</style>
