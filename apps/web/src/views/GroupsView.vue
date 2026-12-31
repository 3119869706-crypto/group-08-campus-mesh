<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  GROUP_MESSAGE_MAX_LENGTH,
  GROUP_NAME_MAX_LENGTH,
  GROUP_NICKNAME_MAX_LENGTH,
  type GroupKind
} from '@campusmesh/shared'
import { useGroupChat } from '../composables/useGroupChat'
import { MAX_RECENT_GROUPS } from '../lib/groups/helpers'

/**
 * 群聊 / 频道页面。
 * 左侧：昵称、创建与加入表单、最近群组；右侧：当前房间、成员、消息与输入区。
 * 消息由 /ws/group 服务端内存转发，不落库、非端到端加密；仅最近群组元信息在本机留存。
 */
const {
  memberId,
  nickname,
  connection,
  connectionLabel,
  group,
  role,
  members,
  messages,
  recentGroups,
  input,
  errorMessage,
  pendingAction,
  awaitingRejoin,
  isOpen,
  busy,
  canSend,
  sendBlockedReason,
  ownerLabel,
  codeLabel,
  onlineCount,
  formatGroupTime,
  clearError,
  persistNickname,
  createGroup,
  joinGroup,
  openRecent,
  forgetRecent,
  leaveGroup,
  sendMessage,
  recallMessage,
  canRecall
} = useGroupChat()

const createName = ref('')
const createKind = ref<GroupKind>('group')
const joinGroupId = ref('')
const joinPasscode = ref('')
const listEl = ref<HTMLElement | null>(null)

const connectionClass = computed(() => {
  switch (connection.value) {
    case 'open':
      return 'badge-open'
    case 'reconnecting':
      return 'badge-reconnecting'
    case 'closed':
      return 'badge-closed'
    default:
      return 'badge-connecting'
  }
})

const inputPlaceholder = computed(() => {
  if (!group.value) return ''
  if (sendBlockedReason.value) {
    return group.value.kind === 'channel' && role.value !== 'owner'
      ? '频道仅管理员可发言'
      : '连接恢复后可继续发送…'
  }
  return '输入消息，Enter 发送 · Shift+Enter 换行'
})

const emptyHint = computed(() => {
  if (!group.value) return ''
  if (group.value.kind === 'channel') {
    return role.value === 'owner'
      ? '频道暂无消息，作为管理员发布第一条通知吧。'
      : '频道暂无消息，仅管理员可发言。'
  }
  return '群聊暂无消息，发一条消息和大家打招呼吧。'
})

function onCreate(): void {
  createGroup(createName.value, createKind.value)
}

function onJoin(): void {
  joinGroup(joinGroupId.value, joinPasscode.value)
}

function onSend(): void {
  if (!canSend.value) return
  sendMessage()
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    onSend()
  }
}

function scrollToBottom(): void {
  void nextTick(() => {
    if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight
  })
}

watch(
  () => group.value?.id,
  (id) => {
    if (id) {
      createName.value = ''
      joinGroupId.value = ''
      joinPasscode.value = ''
    }
    scrollToBottom()
  }
)
watch(() => messages.value.length, scrollToBottom)
</script>

<template>
  <section class="groups-page">
    <!-- 左栏 -->
    <aside class="panel side-panel" aria-label="群聊与频道操作">
      <div class="side-head">
        <div>
          <h2>群聊 / 频道</h2>
          <p class="side-sub">当前昵称：{{ nickname || '未填写' }}</p>
        </div>
        <span class="conn-badge side-badge" :class="connectionClass" role="status">
          <i class="dot"></i>{{ connectionLabel }}
        </span>
      </div>

      <label class="field">
        <span>我的昵称</span>
        <input
          v-model="nickname"
          class="text-input"
          type="text"
          :maxlength="GROUP_NICKNAME_MAX_LENGTH"
          placeholder="群聊内显示的名字"
          autocomplete="off"
          @blur="persistNickname"
        />
      </label>
      <p class="form-hint">昵称保存在本机，创建、加入与重连时沿用。</p>

      <section class="side-section" aria-labelledby="create-heading">
        <h3 id="create-heading">创建群聊 / 频道</h3>
        <form class="form" @submit.prevent="onCreate">
          <label class="field">
            <span>名称</span>
            <input
              v-model="createName"
              class="text-input"
              type="text"
              :maxlength="GROUP_NAME_MAX_LENGTH"
              placeholder="例如：软件工程 8 组"
              autocomplete="off"
            />
          </label>
          <div class="kind-row">
            <span id="create-kind-label" class="field-label">类型</span>
            <div class="kind-options" role="radiogroup" aria-labelledby="create-kind-label">
              <label class="kind-option" :class="{ active: createKind === 'group' }">
                <input v-model="createKind" type="radio" name="group-kind" value="group" />
                群聊
              </label>
              <label class="kind-option" :class="{ active: createKind === 'channel' }">
                <input v-model="createKind" type="radio" name="group-kind" value="channel" />
                频道
              </label>
            </div>
          </div>
          <p class="form-hint">群聊所有人可发言；频道仅管理员可发言。</p>
          <button class="btn primary" type="submit" :disabled="!isOpen || busy">
            {{ pendingAction === 'create' ? '创建中…' : '创建' }}
          </button>
        </form>
      </section>

      <section class="side-section" aria-labelledby="join-heading">
        <h3 id="join-heading">加入群聊 / 频道</h3>
        <form class="form" @submit.prevent="onJoin">
          <div class="field-row">
            <label class="field">
              <span>群号 / 频道号</span>
              <input
                v-model="joinGroupId"
                class="text-input"
                type="text"
                inputmode="numeric"
                maxlength="6"
                placeholder="6 位数字"
                autocomplete="off"
              />
            </label>
            <label class="field">
              <span>口令</span>
              <input
                v-model="joinPasscode"
                class="text-input"
                type="text"
                inputmode="numeric"
                maxlength="4"
                placeholder="4 位数字"
                autocomplete="off"
              />
            </label>
          </div>
          <p class="form-hint">两项都需要；加入后可见服务端保留的最近 100 条消息。</p>
          <button class="btn primary" type="submit" :disabled="!isOpen || busy">
            {{ pendingAction === 'join' ? '加入中…' : '加入' }}
          </button>
        </form>
      </section>

      <section class="side-section" aria-labelledby="recent-heading">
        <div class="recent-head">
          <h3 id="recent-heading">最近加入</h3>
          <span class="recent-count">{{ recentGroups.length }} / {{ MAX_RECENT_GROUPS }}</span>
        </div>
        <ul v-if="recentGroups.length > 0" class="recent-list">
          <li
            v-for="item in recentGroups"
            :key="item.id"
            class="recent-item"
            :class="{ active: group?.id === item.id }"
          >
            <button
              type="button"
              class="recent-open"
              :disabled="!isOpen || busy"
              :aria-label="`打开${item.kind === 'channel' ? '频道' : '群聊'} ${item.name}（${item.id}）`"
              @click="openRecent(item)"
            >
              <span class="kind-pill" :class="item.kind === 'channel' ? 'kind-channel' : 'kind-group'">
                {{ item.kind === 'channel' ? '频道' : '群聊' }}
              </span>
              <span class="recent-text">
                <span class="recent-name">{{ item.name }}</span>
                <span class="recent-sub">{{ item.id }} · {{ item.role === 'owner' ? '创建者' : '成员' }}</span>
              </span>
            </button>
            <button
              type="button"
              class="recent-forget"
              title="从本机最近列表移除"
              :aria-label="`从本机最近列表移除 ${item.name}`"
              @click="forgetRecent(item.id)"
            >
              ×
            </button>
          </li>
        </ul>
        <p v-else class="recent-empty">暂无最近记录。创建或加入后会保存在本机。</p>
      </section>
    </aside>

    <!-- 右栏 -->
    <section class="panel main-panel" aria-label="群聊与频道内容">
      <p class="memory-notice">
        <strong>群聊/频道为服务端内存转发，不落库、非端到端加密</strong>
        ；服务重启后群聊、频道与消息都会清空，请勿发送敏感信息。
      </p>

      <div v-if="errorMessage" class="error-banner" role="alert">
        <span>{{ errorMessage }}</span>
        <button type="button" class="error-dismiss" aria-label="关闭错误提示" @click="clearError">
          ×
        </button>
      </div>

      <!-- 未进入任何群聊/频道 -->
      <div v-if="!group" class="welcome">
        <h1>群聊与频道</h1>
        <p class="lead">
          1v1 私聊仍保持 WebRTC 点对点加密；多人讨论和通知公告请使用这里的新群聊与频道。
          在左侧填写昵称、创建或输入群号与口令加入。
        </p>

        <div class="feature-grid">
          <article class="feature-card">
            <span class="kind-pill kind-group">群聊</span>
            <h2>所有成员可发言</h2>
            <p>
              适合班级讨论、小组协作。群聊内所有成员都可以发送消息；自己的消息可撤回，群主可撤回任意消息。
            </p>
          </article>
          <article class="feature-card">
            <span class="kind-pill kind-channel">频道</span>
            <h2>仅管理员可发言</h2>
            <p>
              适合通知公告。成员使用频道号与口令加入后只读接收；只有创建频道的管理员可以发送，并管理消息。
            </p>
          </article>
        </div>

        <ol class="welcome-steps">
          <li><strong>创建：</strong>在左侧选择“群聊”或“频道”，填写名称后创建，页面会显示 6 位群号/频道号与 4 位口令。</li>
          <li><strong>分享：</strong>把群号/频道号和口令发给同学，对方在左侧“加入”中填写两项即可。</li>
          <li><strong>离线与历史：</strong>成员掉线后身份可保留，重新加入会带回最近 100 条消息；每个房间 24 小时过期。</li>
        </ol>

        <p class="muted small-note">
          最近加入列表、昵称与稳定成员 ID 仅保存在本机浏览器；聊天内容不会写入磁盘，也不做端到端加密。
        </p>
      </div>

      <!-- 已加入的群聊/频道 -->
      <div v-else class="group-view">
        <header class="group-header">
          <div class="group-heading">
            <div class="group-title-line">
              <h2>{{ group.name }}</h2>
              <span class="kind-pill" :class="group.kind === 'channel' ? 'kind-channel' : 'kind-group'">
                {{ group.kind === 'channel' ? '频道' : '群聊' }}
              </span>
            </div>
            <p class="group-meta">
              <span>{{ codeLabel }} <strong class="code">{{ group.id }}</strong></span>
              <span>口令 <strong class="code">{{ group.passcode }}</strong></span>
              <span>{{ group.memberCount }} 人（在线 {{ onlineCount }}）</span>
            </p>
          </div>
          <span class="conn-badge" :class="connectionClass" role="status">
            <i class="dot"></i>{{ connectionLabel }}
          </span>
          <button class="btn ghost" type="button" :disabled="awaitingRejoin" @click="leaveGroup">
            退出
          </button>
        </header>

        <p v-if="role === 'owner'" class="join-hint">
          把{{ codeLabel }}和口令发给同学即可加入；
          {{ group.kind === 'channel' ? '只有你可以发言。' : '所有成员都可以发言。' }}
        </p>

        <div class="member-strip" aria-label="成员列表">
          <span
            v-for="member in members"
            :key="member.id"
            class="member-chip"
            :title="member.online === false ? '离线' : '在线'"
          >
            <i class="online-dot" :class="{ offline: member.online === false }" aria-hidden="true"></i>
            <span class="visually-hidden">{{ member.online === false ? '离线' : '在线' }}</span>
            <span>{{ member.name }}</span>
            <em v-if="member.role === 'owner'">{{ ownerLabel }}</em>
            <span v-if="member.id === memberId" class="self-tag">我</span>
          </span>
        </div>

        <div ref="listEl" class="msg-list" role="log" aria-live="polite" aria-label="消息列表">
          <div
            v-for="message in messages"
            :key="message.id"
            class="bubble-row"
            :class="message.senderId === memberId ? 'is-self' : 'is-peer'"
          >
            <div
              class="bubble"
              :class="[
                message.senderId === memberId ? 'self-bubble' : 'peer-bubble',
                { recalled: message.recalled }
              ]"
            >
              <div class="bubble-head">
                <span class="sender-name">
                  {{ message.senderName }}
                  <em v-if="message.senderId === group.ownerId" class="owner-tag">{{ ownerLabel }}</em>
                </span>
                <time class="bubble-time" :datetime="new Date(message.createdAt).toISOString()">
                  {{ formatGroupTime(message.createdAt) }}
                </time>
              </div>
              <p class="bubble-text">{{ message.content }}</p>
              <div v-if="canRecall(message)" class="bubble-actions">
                <button
                  type="button"
                  class="recall-btn"
                  :aria-label="`撤回 ${message.senderName} 的消息`"
                  @click="recallMessage(message.id)"
                >
                  撤回
                </button>
              </div>
            </div>
          </div>
          <p v-if="messages.length === 0" class="empty-hint">{{ emptyHint }}</p>
        </div>

        <div class="composer">
          <p v-if="sendBlockedReason" class="input-hint" :class="{ 'readonly-hint': !canSend }">
            {{ sendBlockedReason }}
          </p>
          <div class="input-area">
            <label class="visually-hidden" for="group-message-input">输入消息</label>
            <textarea
              id="group-message-input"
              v-model="input"
              class="msg-input"
              rows="2"
              :maxlength="GROUP_MESSAGE_MAX_LENGTH"
              :placeholder="inputPlaceholder"
              :disabled="!canSend"
              @keydown="onKeydown"
            ></textarea>
            <button
              type="button"
              class="btn primary send-btn"
              :disabled="!canSend || !input.trim()"
              @click="onSend"
            >
              发送
            </button>
          </div>
          <div class="composer-foot">
            <span>{{ input.trim().length }} / {{ GROUP_MESSAGE_MAX_LENGTH }}</span>
            <span>Enter 发送 · Shift+Enter 换行</span>
          </div>
        </div>
      </div>
    </section>
  </section>
</template>

<style scoped>
.groups-page {
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
.panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
}
.side-panel {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: calc(100vh - 140px);
  overflow-y: auto;
}
.side-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.side-head h2 {
  margin: 0;
  font-size: 17px;
  color: var(--navy);
}
.side-sub {
  margin: 2px 0 0;
  font-size: 11px;
  color: #7a8699;
  max-width: 190px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.side-badge {
  flex: 0 0 auto;
  font-size: 11px;
  padding: 4px 8px;
}
.conn-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  padding: 6px 11px;
  border-radius: 999px;
  white-space: nowrap;
}
.conn-badge .dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
}
.badge-open {
  background: #e6f4e7;
  color: #3f8f46;
}
.badge-connecting {
  background: var(--light);
  color: var(--blue);
}
.badge-reconnecting {
  background: #fdf0e3;
  color: var(--orange);
}
.badge-closed {
  background: #fbe5e5;
  color: #c0392b;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: #4a5568;
}
.field-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.text-input {
  width: 100%;
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 7px 10px;
  font-size: 13px;
  font-family: inherit;
  color: #262626;
  background: #fff;
}
.text-input:focus {
  outline: none;
  border-color: var(--blue);
}
.form-hint {
  margin: 0;
  font-size: 11px;
  line-height: 1.55;
  color: #7a8699;
}
.side-section {
  padding-top: 9px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.side-section h3 {
  margin: 0;
  font-size: 13px;
  color: var(--navy);
}
.form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.kind-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.field-label {
  flex: 0 0 auto;
  font-size: 12px;
  color: #4a5568;
}
.kind-options {
  flex: 1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.kind-option {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: #fff;
  color: #4a5568;
  font-size: 12px;
  cursor: pointer;
}
.kind-option input {
  accent-color: var(--blue);
  margin: 0;
}
.kind-option.active {
  border-color: var(--blue);
  background: var(--light);
  color: var(--blue);
  font-weight: 600;
}
.recent-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.recent-count {
  font-size: 11px;
  color: #8a94a6;
}
.recent-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.recent-item {
  display: flex;
  align-items: stretch;
  gap: 2px;
  border: 1px solid transparent;
  border-radius: 10px;
}
.recent-item:hover {
  background: var(--pale);
}
.recent-item.active {
  background: var(--pale);
  border-color: var(--border);
}
.recent-open {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  font-family: inherit;
}
.recent-open:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.recent-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.recent-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--navy);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.recent-sub {
  font-size: 11px;
  color: #7a8699;
}
.recent-forget {
  flex: 0 0 auto;
  border: 0;
  background: transparent;
  color: #9aa5b5;
  border-radius: 6px;
  padding: 4px 7px;
  font-size: 16px;
  line-height: 1.2;
  cursor: pointer;
  font-family: inherit;
}
.recent-forget:hover {
  color: #c0392b;
  background: #fbe5e5;
}
.recent-empty {
  margin: 0;
  font-size: 12px;
  line-height: 1.75;
  color: #8a94a6;
}
.kind-pill {
  display: inline-block;
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.6;
}
.kind-group {
  background: var(--light);
  color: var(--blue);
}
.kind-channel {
  background: #fdf0e3;
  color: var(--orange);
}
.btn {
  border: 0;
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
}
.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn.primary {
  background: var(--blue);
  color: #fff;
}
.btn.ghost {
  background: #fff;
  border: 1px solid var(--border);
  color: var(--gray);
  padding: 7px 12px;
}
.main-panel {
  padding: 0;
  overflow: hidden;
  min-height: 600px;
  display: flex;
  flex-direction: column;
}
.memory-notice {
  margin: 0;
  padding: 10px 22px;
  background: #fff7e6;
  border-bottom: 1px solid #f3dfbf;
  color: #8a5a13;
  font-size: 12px;
  line-height: 1.65;
}
.memory-notice strong {
  color: #7a4a08;
}
.error-banner {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin: 12px 22px 0;
  padding: 10px 12px;
  border-radius: 8px;
  background: #fbe5e5;
  color: #a12626;
  font-size: 13px;
  line-height: 1.5;
}
.error-banner span {
  flex: 1;
  min-width: 0;
  word-break: break-word;
}
.error-dismiss {
  flex: 0 0 auto;
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 16px;
  line-height: 1;
  padding: 0 2px;
  cursor: pointer;
  font-family: inherit;
}
.welcome {
  padding: 24px 26px 30px;
}
.welcome h1 {
  margin: 0 0 10px;
  font-size: 26px;
  color: var(--navy);
}
.lead {
  margin: 0 0 18px;
  max-width: 780px;
  font-size: 14px;
  line-height: 1.8;
  color: #4a5568;
}
.feature-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
  margin-bottom: 18px;
}
.feature-card {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px;
  background: var(--pale);
}
.feature-card h2 {
  margin: 10px 0 6px;
  font-size: 15px;
  color: var(--navy);
}
.feature-card p {
  margin: 0;
  font-size: 13px;
  line-height: 1.75;
  color: #58657a;
}
.welcome-steps {
  margin: 0 0 16px;
  padding-left: 20px;
  color: #4a5568;
  font-size: 13px;
  line-height: 1.9;
}
.welcome-steps strong {
  color: var(--navy);
}
.small-note {
  margin: 0;
  line-height: 1.8;
}
.group-view {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.group-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 22px;
  border-bottom: 1px solid var(--border);
}
.group-heading {
  flex: 1;
  min-width: 0;
}
.group-title-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.group-title-line h2 {
  margin: 0;
  font-size: 18px;
  color: var(--navy);
  word-break: break-word;
}
.group-meta {
  margin: 6px 0 0;
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  font-size: 12px;
  color: #6b7a90;
}
.code {
  color: var(--navy);
  font-weight: 700;
  letter-spacing: 0.5px;
  background: var(--pale);
  border: 1px solid var(--border);
  border-radius: 5px;
  padding: 1px 6px;
  font-family: ui-monospace, Consolas, 'Courier New', monospace;
}
.join-hint {
  margin: 0;
  padding: 8px 22px;
  background: var(--pale);
  border-bottom: 1px solid var(--border);
  font-size: 12px;
  line-height: 1.65;
  color: #4a5568;
}
.member-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 22px;
  border-bottom: 1px solid var(--border);
  background: #fff;
  max-height: 86px;
  overflow-y: auto;
}
.member-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--pale);
  color: #4a5568;
  font-size: 12px;
  line-height: 1.6;
}
.online-dot {
  flex: 0 0 7px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #3f8f46;
}
.online-dot.offline {
  background: #c2cad6;
}
.member-chip em {
  font-style: normal;
  font-size: 10px;
  color: var(--blue);
  background: var(--light);
  border-radius: 4px;
  padding: 0 4px;
}
.self-tag {
  font-size: 10px;
  color: #7a8699;
}
.msg-list {
  flex: 1;
  min-height: 280px;
  max-height: 480px;
  overflow-y: auto;
  padding: 18px 22px;
  background: #fbfcfe;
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
  max-width: 76%;
  padding: 8px 12px 9px;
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
.bubble.recalled {
  background: #eef1f5;
  color: #7a8699;
}
.bubble-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 3px;
}
.sender-name {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 12px;
  font-weight: 600;
  color: #39506f;
}
.owner-tag {
  flex: 0 0 auto;
  font-style: normal;
  font-size: 10px;
  font-weight: 600;
  background: rgba(37, 99, 235, 0.12);
  color: var(--blue);
  border-radius: 4px;
  padding: 0 4px;
}
.bubble-time {
  flex: 0 0 auto;
  font-size: 11px;
  color: #7a8699;
  white-space: nowrap;
}
.bubble-text {
  margin: 0;
  font-size: 14px;
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
}
.bubble.recalled .bubble-text {
  font-style: italic;
}
.bubble-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 3px;
}
.recall-btn {
  border: 0;
  background: transparent;
  border-radius: 4px;
  padding: 1px 2px;
  font-family: inherit;
  font-size: 11px;
  color: #7a8699;
  cursor: pointer;
}
.recall-btn:hover {
  color: #c0392b;
  text-decoration: underline;
}
.empty-hint {
  max-width: 380px;
  margin: 48px auto 0;
  text-align: center;
  color: #7a8699;
  font-size: 13px;
  line-height: 1.8;
}
.composer {
  border-top: 1px solid var(--border);
  padding: 10px 22px 12px;
  background: #fff;
}
.input-hint {
  margin: 0 0 8px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--blue);
}
.input-hint.readonly-hint {
  color: var(--orange);
  font-weight: 600;
}
.input-area {
  display: flex;
  align-items: stretch;
  gap: 10px;
}
.msg-input {
  flex: 1;
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 9px 12px;
  font-family: inherit;
  font-size: 14px;
  resize: none;
  color: #262626;
}
.msg-input:focus {
  outline: none;
  border-color: var(--blue);
}
.msg-input:disabled {
  background: #f5f7fb;
  color: #8a94a6;
  cursor: not-allowed;
}
.send-btn {
  width: 90px;
}
.composer-foot {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  margin-top: 5px;
  font-size: 11px;
  color: #8a94a6;
}
@media (max-width: 900px) {
  .groups-page {
    grid-template-columns: 1fr;
  }
  .side-panel {
    max-height: none;
  }
  .main-panel {
    min-height: 480px;
  }
  .feature-grid {
    grid-template-columns: 1fr;
  }
  .msg-list {
    max-height: 360px;
  }
}
@media (max-width: 560px) {
  .group-header {
    flex-wrap: wrap;
    padding: 12px 16px;
  }
  .group-heading {
    flex-basis: 100%;
  }
  .memory-notice,
  .join-hint,
  .member-strip {
    padding-left: 16px;
    padding-right: 16px;
  }
  .error-banner {
    margin-left: 16px;
    margin-right: 16px;
  }
  .welcome {
    padding: 18px 16px 22px;
  }
  .msg-list {
    padding: 14px 16px;
  }
  .composer {
    padding: 10px 16px 12px;
  }
  .bubble {
    max-width: 88%;
  }
}
</style>
