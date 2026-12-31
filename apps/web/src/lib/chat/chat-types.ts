import type { ChatConnectionKind } from '@campusmesh/shared'

/**
 * Issue #12：私聊会话 UI 与本地消息存储。
 * 连接状态复用 #11 shared 中的 ChatConnectionKind（含 reconnecting）。
 */

export type MessageStatus = 'sending' | 'sent' | 'failed'

/** 一条持久化聊天消息；conversationId 即 6 位房间号 */
export interface ChatMessage {
  id: string
  conversationId: string
  self: boolean
  text: string
  ts: number
  status: MessageStatus
  /** 已撤回：UI 仅显示占位文案；旧记录缺省视为未撤回 */
  recalled?: boolean
}

/** 本地会话（一个房间对应一条记录，刷新后仍可在会话列表看到历史） */
export interface Conversation {
  /** 房间号，作为会话主键 */
  id: string
  passcode: string
  peerId: string
  /** 最后一条消息预览 */
  lastMessage: string
  lastActive: number
  /** 最近一次连接状态（仅当前活跃房间实时更新，历史会话为 offline/历史） */
  connection: ChatConnectionKind
  createdAt: number
}

/** 会话列表项的展示模型（由 Conversation + 最后消息派生） */
export interface ConversationView extends Conversation {
  preview: string
  timeLabel: string
}
