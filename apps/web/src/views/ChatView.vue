<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useChatRoom } from '../composables/useChatRoom'

/**
 * Issue #11：WebRTC 1v1 私聊房间聊天（最小可用连通性界面）。
 * 完整会话列表 / IndexedDB 本地存储 / 断线补发在 #12 扩展。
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
  inRoom,
  canSend,
  createRoom,
  joinRoom,
  sendMessage,
  retryMessage,
  leaveRoom
} = useChatRoom()

const joinRoomId = ref('')
const joinPasscode = ref('')
const listEl = ref<HTMLElement | null>(null)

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
</script>

<template>
  <section class="chat-page">
    <!-- 未进入房间：创建 / 加入 -->
    <div v-if="!inRoom" class="card join-card">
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

    <!-- 房间内：聊天 -->
    <div v-else class="card room-card">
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
          <div class="bubble" :class="m.self ? 'self-bubble' : 'peer-bubble'">
            <p class="bubble-text">{{ m.text }}</p>
            <button v-if="m.status === 'failed'" class="retry-btn" @click="retryMessage(m)">发送失败，点击重试</button>
            <span v-else-if="m.self && m.status === 'sending'" class="bubble-status">发送中…</span>
            <span v-else-if="m.self && m.status === 'sent'" class="bubble-status sent">已送达</span>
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
      <p v-if="!canSend" class="muted input-hint">DataChannel 尚未就绪，连接建立后可发送；断线会自动重连。</p>
    </div>
  </section>
</template>

<style scoped>
.chat-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.join-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  margin: 16px 0;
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
  padding: 0;
  overflow: hidden;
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
.badge-direct {
  background: #e6f4e7;
  color: #3f8f46;
}
.badge-relay {
  background: #fdf0e3;
  color: var(--orange);
}
.badge-connecting {
  background: var(--light);
  color: var(--blue);
}
.badge-reconnecting {
  background: #fdf0e3;
  color: var(--orange);
}
.badge-offline {
  background: #fbe5e5;
  color: #c0392b;
}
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
.bubble-row.is-peer {
  justify-content: flex-start;
}
.bubble-row.is-self {
  justify-content: flex-end;
}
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
.bubble-status {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  color: #6b7a90;
}
.bubble-status.sent {
  color: #3f8f46;
}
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
.send-btn {
  width: 96px;
}
.input-hint {
  margin: 0;
  padding: 0 22px 14px;
  font-size: 12px;
}
@media (max-width: 760px) {
  .join-grid {
    grid-template-columns: 1fr;
  }
  .room-header {
    flex-wrap: wrap;
  }
}
</style>
