import type { ChatMessage, Conversation, ConversationView, MessageStatus } from './chat-types'

/** 会话列表最后一条消息预览，截断并去掉换行 */
export function previewMessage(text: string, max = 30): string {
  const oneLine = text.replace(/\s+/g, ' ').trim()
  if (oneLine.length <= max) return oneLine
  return `${oneLine.slice(0, max)}…`
}

/** 按时间升序排序消息（不修改原数组） */
export function sortMessagesByTs(messages: ChatMessage[]): ChatMessage[] {
  return [...messages].sort((a, b) => a.ts - b.ts)
}

/** 筛选需要在重连后补发的消息：发送失败或仍处于 sending（连接中断时未确认），已撤回的不再补发 */
export function pendingMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.filter(m => !m.recalled && (m.status === 'failed' || m.status === 'sending'))
}

/** 会话列表时间标签：今天显示 HH:MM，今年显示 MM-DD，更早显示 YYYY-MM-DD */
export function formatConvTime(ts: number, now: number = Date.now()): string {
  const d = new Date(ts)
  const n = new Date(now)
  const pad = (x: number) => String(x).padStart(2, '0')
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()
  if (sameDay) return `${pad(d.getHours())}:${pad(d.getMinutes())}`
  if (d.getFullYear() === n.getFullYear()) return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** 由会话记录派生列表展示模型 */
export function toConversationView(conv: Conversation, now: number = Date.now()): ConversationView {
  return {
    ...conv,
    preview: previewMessage(conv.lastMessage || '暂无消息'),
    timeLabel: formatConvTime(conv.lastActive || conv.createdAt, now)
  }
}

/** 会话列表按最后活跃时间倒序 */
export function sortConversations(list: Conversation[]): Conversation[] {
  return [...list].sort((a, b) => (b.lastActive || b.createdAt) - (a.lastActive || a.createdAt))
}

/** 构造/更新会话记录（合并已有字段，保留 createdAt；patch 优先于 prev） */
export function upsertConversation(
  prev: Conversation | undefined,
  patch: Partial<Conversation> & { id: string }
): Conversation {
  const now = Date.now()
  return {
    id: patch.id,
    passcode: patch.passcode ?? prev?.passcode ?? '',
    peerId: patch.peerId ?? prev?.peerId ?? '',
    lastMessage: patch.lastMessage ?? prev?.lastMessage ?? '',
    lastActive: patch.lastActive ?? now,
    connection: patch.connection ?? prev?.connection ?? 'connecting',
    createdAt: prev?.createdAt ?? now
  }
}

/** 发送状态是否为终态（sent/failed） */
export function isTerminalStatus(status: MessageStatus): boolean {
  return status === 'sent' || status === 'failed'
}
