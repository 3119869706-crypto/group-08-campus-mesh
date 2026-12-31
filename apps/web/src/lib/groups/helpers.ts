import {
  GROUP_HISTORY_LIMIT,
  GROUP_NICKNAME_MAX_LENGTH,
  GROUP_RECALLED_CONTENT,
  type GroupErrorCode,
  type GroupInfo,
  type GroupKind,
  type GroupMember,
  type GroupMessage,
  type GroupRole,
  type GroupServerMessage
} from '@campusmesh/shared'

/**
 * 群聊 / 频道的纯函数工具：协议解析、权限、最近群组本地存储与身份。
 * 这些消息由服务端内存转发，不落库、非端到端加密。
 */

export const GROUP_RECENT_GROUPS_KEY = 'campusmesh.groups.recent.v1'
export const GROUP_MEMBER_ID_KEY = 'campusmesh.groups.member-id.v1'
export const GROUP_NICKNAME_KEY = 'campusmesh.groups.nickname.v1'
export const MAX_RECENT_GROUPS = 12

export interface GroupStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export type GroupConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed'

export interface GroupIdentity {
  memberId: string
  nickname: string
}

export interface RecentGroup {
  id: string
  name: string
  kind: GroupKind
  ownerId: string
  passcode: string
  role: GroupRole
  lastMessage: string
  lastActive: number
}

function defaultStorage(): GroupStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function isValidGroupId(value: string): boolean {
  return /^\d{6}$/.test(value.trim())
}

export function isValidPasscode(value: string): boolean {
  return /^\d{4}$/.test(value.trim())
}

/** 推导群聊 WebSocket 地址；开发环境由 vite 把 /ws 代理到 3000 端口。 */
export function buildGroupSocketUrl(): string {
  if (typeof window === 'undefined') return '/ws/group'
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${window.location.host}/ws/group`
}

export function createGroupMemberId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `member_${crypto.randomUUID()}`
  }
  return `member_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

function defaultNickname(memberId: string): string {
  const tail = memberId.replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase()
  return `同学${tail || '0000'}`
}

/**
 * 读取本机稳定成员 ID 与昵称；不存在时生成并写入 localStorage。
 * memberId 用于把重连/刷新识别为同一成员，昵称用于群内显示。
 */
export function loadGroupIdentity(
  storage: GroupStorage | null = defaultStorage()
): GroupIdentity {
  let memberId = ''
  let nickname = ''
  try {
    memberId = storage?.getItem(GROUP_MEMBER_ID_KEY)?.trim() ?? ''
    nickname = storage?.getItem(GROUP_NICKNAME_KEY)?.trim() ?? ''
  } catch {
    // localStorage 不可用时仍然返回内存身份，保证页面可演示。
  }
  if (!memberId || memberId.length > 128) {
    memberId = createGroupMemberId()
    try {
      storage?.setItem(GROUP_MEMBER_ID_KEY, memberId)
    } catch {
      /* ignore */
    }
  }
  const cleanNickname = nickname.slice(0, GROUP_NICKNAME_MAX_LENGTH)
  if (cleanNickname) {
    return { memberId, nickname: cleanNickname }
  }
  const fallback = defaultNickname(memberId)
  try {
    storage?.setItem(GROUP_NICKNAME_KEY, fallback)
  } catch {
    /* ignore */
  }
  return { memberId, nickname: fallback }
}

/** 保存用户输入昵称；空昵称不覆盖已有值。返回实际保存的昵称。 */
export function saveGroupNickname(
  nickname: string,
  storage: GroupStorage | null = defaultStorage()
): string {
  const clean = nickname.trim().slice(0, GROUP_NICKNAME_MAX_LENGTH)
  if (!clean) return ''
  try {
    storage?.setItem(GROUP_NICKNAME_KEY, clean)
  } catch {
    /* ignore */
  }
  return clean
}

function isRecentGroup(value: unknown): value is RecentGroup {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<RecentGroup>
  return (
    typeof item.id === 'string' &&
    /^\d{6}$/.test(item.id) &&
    typeof item.name === 'string' &&
    (item.kind === 'group' || item.kind === 'channel') &&
    typeof item.ownerId === 'string' &&
    typeof item.passcode === 'string' &&
    /^\d{4}$/.test(item.passcode) &&
    (item.role === 'owner' || item.role === 'member') &&
    typeof item.lastMessage === 'string' &&
    typeof item.lastActive === 'number' &&
    Number.isFinite(item.lastActive)
  )
}

export function sortRecentGroups(list: RecentGroup[]): RecentGroup[] {
  return [...list].sort((a, b) => b.lastActive - a.lastActive || a.id.localeCompare(b.id))
}

export function loadRecentGroups(
  storage: GroupStorage | null = defaultStorage()
): RecentGroup[] {
  try {
    const raw = storage?.getItem(GROUP_RECENT_GROUPS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return sortRecentGroups(parsed.filter(isRecentGroup)).slice(0, MAX_RECENT_GROUPS)
  } catch {
    return []
  }
}

export function saveRecentGroups(
  list: RecentGroup[],
  storage: GroupStorage | null = defaultStorage()
): void {
  try {
    storage?.setItem(
      GROUP_RECENT_GROUPS_KEY,
      JSON.stringify(sortRecentGroups(list).slice(0, MAX_RECENT_GROUPS))
    )
  } catch {
    // 本地记录只是便利功能，写入失败不影响当前内存会话。
  }
}

export interface RememberRecentOptions {
  lastMessage?: string
  lastActive?: number
}

/** 创建/加入/收到新消息时更新最近群组，保留旧消息预览并置顶。 */
export function rememberRecentGroup(
  list: RecentGroup[],
  group: GroupInfo,
  role: GroupRole,
  options: RememberRecentOptions = {}
): RecentGroup[] {
  const existing = list.find(item => item.id === group.id)
  const entry: RecentGroup = {
    id: group.id,
    name: group.name,
    kind: group.kind,
    ownerId: group.ownerId,
    passcode: group.passcode,
    role,
    lastMessage: options.lastMessage ?? existing?.lastMessage ?? '',
    lastActive: options.lastActive ?? existing?.lastActive ?? Date.now()
  }
  return sortRecentGroups([entry, ...list.filter(item => item.id !== group.id)]).slice(
    0,
    MAX_RECENT_GROUPS
  )
}

export function removeRecentGroup(list: RecentGroup[], groupId: string): RecentGroup[] {
  return list.filter(item => item.id !== groupId)
}

export function formatGroupTime(timestamp: number, now: number = Date.now()): string {
  const date = new Date(timestamp)
  const current = new Date(now)
  const pad = (value: number): string => String(value).padStart(2, '0')
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  if (
    date.getFullYear() === current.getFullYear() &&
    date.getMonth() === current.getMonth() &&
    date.getDate() === current.getDate()
  ) {
    return clock
  }
  if (date.getFullYear() === current.getFullYear()) {
    return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${clock}`
  }
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${clock}`
}

/** 追加或按 id 替换消息，并按最近条数截断；用于 WebSocket 回显去重。 */
export function upsertGroupMessage(
  messages: GroupMessage[],
  incoming: GroupMessage,
  limit: number = GROUP_HISTORY_LIMIT
): GroupMessage[] {
  const index = messages.findIndex(message => message.id === incoming.id)
  if (index >= 0) {
    const next = messages.slice()
    next[index] = incoming
    return next
  }
  const next = [...messages, incoming]
  const cap = Math.max(1, Math.floor(limit))
  return next.length > cap ? next.slice(-cap) : next
}

/** 把撤回事件应用到本地消息；没有命中时返回原数组，避免不必要的更新。 */
export function applyGroupRecall(messages: GroupMessage[], messageId: string): GroupMessage[] {
  let changed = false
  const next = messages.map(message => {
    if (message.id !== messageId || message.recalled) return message
    changed = true
    return { ...message, content: GROUP_RECALLED_CONTENT, recalled: true }
  })
  return changed ? next : messages
}

export function canSendGroupMessage(
  group: Pick<GroupInfo, 'kind' | 'ownerId'> | null,
  role: GroupRole | null,
  memberId: string
): boolean {
  if (!group || !role) return false
  if (group.kind === 'group') return true
  return role === 'owner' && group.ownerId === memberId
}

export function canRecallGroupMessage(
  message: Pick<GroupMessage, 'senderId' | 'recalled'>,
  memberId: string,
  ownerId: string
): boolean {
  if (message.recalled) return false
  return message.senderId === memberId || ownerId === memberId
}

// ============ 服务端消息运行时校验 ============

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isGroupKind(value: unknown): value is GroupKind {
  return value === 'group' || value === 'channel'
}

function isGroupRole(value: unknown): value is GroupRole {
  return value === 'owner' || value === 'member'
}

function isGroupInfo(value: unknown): value is GroupInfo {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    isGroupKind(value.kind) &&
    typeof value.ownerId === 'string' &&
    typeof value.passcode === 'string' &&
    typeof value.memberCount === 'number'
  )
}

function isGroupMember(value: unknown): value is GroupMember {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    isGroupRole(value.role) &&
    (value.online === undefined || typeof value.online === 'boolean')
  )
}

function isGroupMessage(value: unknown): value is GroupMessage {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    typeof value.groupId === 'string' &&
    typeof value.senderId === 'string' &&
    typeof value.senderName === 'string' &&
    typeof value.content === 'string' &&
    typeof value.createdAt === 'number' &&
    typeof value.recalled === 'boolean'
  )
}

function isMemberArray(value: unknown): value is GroupMember[] {
  return Array.isArray(value) && value.every(isGroupMember)
}

function isMessageArray(value: unknown): value is GroupMessage[] {
  return Array.isArray(value) && value.every(isGroupMessage)
}

export function parseGroupServerMessage(raw: string): GroupServerMessage | null {
  let value: unknown
  try {
    value = JSON.parse(raw) as unknown
  } catch {
    return null
  }
  if (!isRecord(value) || typeof value.type !== 'string') return null

  switch (value.type) {
    case 'hello':
      return typeof value.peerId === 'string' ? { type: 'hello', peerId: value.peerId } : null
    case 'group:created':
      if (!isGroupInfo(value.group) || !isMessageArray(value.messages)) return null
      return { type: 'group:created', group: value.group, messages: value.messages }
    case 'group:joined':
      if (
        !isGroupInfo(value.group) ||
        !isMemberArray(value.members) ||
        !isMessageArray(value.messages) ||
        !isGroupRole(value.role)
      ) {
        return null
      }
      return {
        type: 'group:joined',
        group: value.group,
        members: value.members,
        messages: value.messages,
        role: value.role
      }
    case 'group:members':
      if (typeof value.groupId !== 'string' || !isMemberArray(value.members)) return null
      return { type: 'group:members', groupId: value.groupId, members: value.members }
    case 'group:message':
      if (typeof value.groupId !== 'string' || !isGroupMessage(value.message)) return null
      return { type: 'group:message', groupId: value.groupId, message: value.message }
    case 'group:recall':
      if (typeof value.groupId !== 'string' || typeof value.messageId !== 'string') return null
      return { type: 'group:recall', groupId: value.groupId, messageId: value.messageId }
    case 'error':
      if (typeof value.code !== 'string' || typeof value.message !== 'string') return null
      return { type: 'error', code: value.code as GroupErrorCode, message: value.message }
    default:
      return null
  }
}
