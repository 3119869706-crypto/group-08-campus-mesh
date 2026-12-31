import { randomInt, randomUUID } from 'node:crypto'
import {
  GROUP_HISTORY_LIMIT,
  GROUP_MAX_MEMBERS,
  GROUP_MESSAGE_MAX_LENGTH,
  GROUP_NAME_MAX_LENGTH,
  GROUP_NICKNAME_MAX_LENGTH,
  GROUP_RECALLED_CONTENT,
  GROUP_TTL_MS,
  type GroupErrorCode,
  type GroupInfo,
  type GroupKind,
  type GroupMember,
  type GroupMessage,
  type GroupRole
} from '@campusmesh/shared'

/**
 * 纯内存的群聊 / 频道存储。
 *
 * - 群号 6 位、口令 4 位，均为数字字符串；
 * - 成员与最近 100 条消息只存在进程内存中，TTL 24 小时，服务重启即清空；
 * - 频道只有 ownerId 可以发言，群聊所有成员都可以发言；
 * - 不做端到端加密，也不写数据库。
 */

export interface GroupStoreOptions {
  now?: () => number
  ttlMs?: number
  maxMembers?: number
  historyLimit?: number
  maxMessageLength?: number
  maxNameLength?: number
  maxNicknameLength?: number
  generateGroupId?: () => string
  generatePasscode?: () => string
  generateMessageId?: () => string
}

export type GroupCreateResult =
  | { ok: true; group: GroupInfo }
  | { ok: false; code: GroupErrorCode }

export type GroupJoinResult =
  | {
      ok: true
      group: GroupInfo
      members: GroupMember[]
      messages: GroupMessage[]
      role: GroupRole
    }
  | { ok: false; code: GroupErrorCode }

export type GroupLeaveResult =
  | { ok: true; group: GroupInfo; members: GroupMember[] }
  | { ok: false; code: GroupErrorCode }

export type GroupMessageResult =
  | { ok: true; message: GroupMessage }
  | { ok: false; code: GroupErrorCode }

export type GroupRecallResult =
  | { ok: true; message: GroupMessage }
  | { ok: false; code: GroupErrorCode }

interface GroupRecord {
  id: string
  name: string
  kind: GroupKind
  ownerId: string
  passcode: string
  createdAt: number
  expiresAt: number
  members: Map<string, GroupMember>
  messages: GroupMessage[]
}

interface LookupResult {
  record?: GroupRecord
  code?: 'GROUP_NOT_FOUND' | 'GROUP_EXPIRED'
}

const ID_MAX_LENGTH = 128

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function copyMember(member: GroupMember): GroupMember {
  return { id: member.id, name: member.name, role: member.role }
}

function copyMessage(message: GroupMessage): GroupMessage {
  return {
    id: message.id,
    groupId: message.groupId,
    senderId: message.senderId,
    senderName: message.senderName,
    content: message.content,
    createdAt: message.createdAt,
    recalled: message.recalled
  }
}

export class GroupStore {
  private readonly groups = new Map<string, GroupRecord>()
  private readonly now: () => number
  private readonly ttlMs: number
  private readonly maxMembers: number
  private readonly historyLimit: number
  private readonly maxMessageLength: number
  private readonly maxNameLength: number
  private readonly maxNicknameLength: number
  private readonly generateGroupId: () => string
  private readonly generatePasscode: () => string
  private readonly generateMessageId: () => string

  constructor(options: GroupStoreOptions = {}) {
    this.now = options.now ?? (() => Date.now())
    this.ttlMs = options.ttlMs ?? GROUP_TTL_MS
    this.maxMembers = options.maxMembers ?? GROUP_MAX_MEMBERS
    this.historyLimit = options.historyLimit ?? GROUP_HISTORY_LIMIT
    this.maxMessageLength = options.maxMessageLength ?? GROUP_MESSAGE_MAX_LENGTH
    this.maxNameLength = options.maxNameLength ?? GROUP_NAME_MAX_LENGTH
    this.maxNicknameLength = options.maxNicknameLength ?? GROUP_NICKNAME_MAX_LENGTH
    this.generateGroupId =
      options.generateGroupId ?? (() => String(randomInt(100000, 1000000)))
    this.generatePasscode = options.generatePasscode ?? (() => String(randomInt(1000, 10000)))
    this.generateMessageId = options.generateMessageId ?? (() => randomUUID())
  }

  get size(): number {
    return this.groups.size
  }

  create(
    name: string,
    kind: GroupKind,
    ownerId: string,
    ownerName: string
  ): GroupCreateResult {
    const cleanName = toText(name)
    if (!cleanName || cleanName.length > this.maxNameLength) {
      return { ok: false, code: 'INVALID_NAME' }
    }
    if (kind !== 'group' && kind !== 'channel') {
      return { ok: false, code: 'INVALID_KIND' }
    }
    const cleanOwnerId = toText(ownerId)
    if (!cleanOwnerId || cleanOwnerId.length > ID_MAX_LENGTH) {
      return { ok: false, code: 'INVALID_OWNER' }
    }
    const cleanOwnerName = toText(ownerName)
    if (!cleanOwnerName || cleanOwnerName.length > this.maxNicknameLength) {
      return { ok: false, code: 'INVALID_NICKNAME' }
    }

    const id = this.allocateGroupId()
    const passcode = this.generatePasscode()
    if (!/^\d{4}$/.test(passcode)) {
      throw new Error('GroupStore passcode generator must return 4 digits')
    }
    const now = this.now()
    const owner: GroupMember = {
      id: cleanOwnerId,
      name: cleanOwnerName,
      role: 'owner'
    }
    const record: GroupRecord = {
      id,
      name: cleanName,
      kind,
      ownerId: cleanOwnerId,
      passcode,
      createdAt: now,
      expiresAt: now + this.ttlMs,
      members: new Map([[cleanOwnerId, owner]]),
      messages: []
    }
    this.groups.set(id, record)
    return { ok: true, group: this.toInfo(record) }
  }

  join(
    groupId: string,
    passcode: string,
    memberId: string,
    name: string
  ): GroupJoinResult {
    const cleanMemberId = toText(memberId)
    if (!cleanMemberId || cleanMemberId.length > ID_MAX_LENGTH) {
      return { ok: false, code: 'INVALID_MEMBER' }
    }
    const cleanName = toText(name)
    if (!cleanName || cleanName.length > this.maxNicknameLength) {
      return { ok: false, code: 'INVALID_NICKNAME' }
    }

    const lookup = this.lookup(groupId)
    if (!lookup.record) {
      return { ok: false, code: lookup.code ?? 'GROUP_NOT_FOUND' }
    }
    const record = lookup.record
    if (record.passcode !== toText(passcode)) {
      return { ok: false, code: 'INVALID_PASSCODE' }
    }

    const role: GroupRole = cleanMemberId === record.ownerId ? 'owner' : 'member'
    const existing = record.members.get(cleanMemberId)
    if (existing) {
      existing.name = cleanName
      existing.role = role
    } else {
      if (record.members.size >= this.maxMembers) {
        return { ok: false, code: 'GROUP_FULL' }
      }
      record.members.set(cleanMemberId, { id: cleanMemberId, name: cleanName, role })
    }

    return {
      ok: true,
      group: this.toInfo(record),
      members: this.memberList(record),
      messages: this.messageHistory(record, this.historyLimit),
      role
    }
  }

  leave(groupId: string, memberId: string): GroupLeaveResult {
    const lookup = this.lookup(groupId)
    if (!lookup.record) {
      return { ok: false, code: lookup.code ?? 'GROUP_NOT_FOUND' }
    }
    const record = lookup.record
    if (!record.members.delete(toText(memberId))) {
      return { ok: false, code: 'NOT_IN_GROUP' }
    }
    return { ok: true, group: this.toInfo(record), members: this.memberList(record) }
  }

  hasMember(groupId: string, memberId: string): boolean {
    const lookup = this.lookup(groupId)
    return Boolean(lookup.record?.members.has(toText(memberId)))
  }

  listMembers(groupId: string): GroupMember[] | null {
    const lookup = this.lookup(groupId)
    return lookup.record ? this.memberList(lookup.record) : null
  }

  get(groupId: string): GroupInfo | undefined {
    const lookup = this.lookup(groupId)
    return lookup.record ? this.toInfo(lookup.record) : undefined
  }

  recentMessages(groupId: string, limit = this.historyLimit): GroupMessage[] | null {
    const lookup = this.lookup(groupId)
    if (!lookup.record) return null
    const count = Math.max(0, Math.min(Math.floor(limit), lookup.record.messages.length))
    if (count === 0) return []
    return lookup.record.messages.slice(-count).map(copyMessage)
  }

  addMessage(groupId: string, senderId: string, content: string): GroupMessageResult {
    const text = toText(content)
    if (!text) {
      return { ok: false, code: 'INVALID_MESSAGE' }
    }
    if (text.length > this.maxMessageLength) {
      return { ok: false, code: 'MESSAGE_TOO_LONG' }
    }

    const lookup = this.lookup(groupId)
    if (!lookup.record) {
      return { ok: false, code: lookup.code ?? 'GROUP_NOT_FOUND' }
    }
    const record = lookup.record
    const member = record.members.get(toText(senderId))
    if (!member) {
      return { ok: false, code: 'NOT_IN_GROUP' }
    }
    if (record.kind === 'channel' && member.id !== record.ownerId) {
      return { ok: false, code: 'FORBIDDEN' }
    }

    const message: GroupMessage = {
      id: this.allocateMessageId(record),
      groupId: record.id,
      senderId: member.id,
      senderName: member.name,
      content: text,
      createdAt: this.now(),
      recalled: false
    }
    record.messages.push(message)
    if (record.messages.length > this.historyLimit) {
      record.messages.splice(0, record.messages.length - this.historyLimit)
    }
    return { ok: true, message: copyMessage(message) }
  }

  recallMessage(groupId: string, messageId: string, actorId: string): GroupRecallResult {
    const lookup = this.lookup(groupId)
    if (!lookup.record) {
      return { ok: false, code: lookup.code ?? 'GROUP_NOT_FOUND' }
    }
    const record = lookup.record
    const cleanActorId = toText(actorId)
    const message = record.messages.find(m => m.id === toText(messageId))
    if (!message) {
      return { ok: false, code: 'MESSAGE_NOT_FOUND' }
    }
    if (cleanActorId !== message.senderId && cleanActorId !== record.ownerId) {
      return { ok: false, code: 'FORBIDDEN' }
    }
    if (!message.recalled) {
      message.content = GROUP_RECALLED_CONTENT
      message.recalled = true
    }
    return { ok: true, message: copyMessage(message) }
  }

  /** 清理过期群聊/频道，返回被删除的群号，便于 WebSocket 层同步在线状态。 */
  cleanup(): string[] {
    const now = this.now()
    const removed: string[] = []
    for (const [groupId, record] of this.groups) {
      if (record.expiresAt <= now) {
        this.groups.delete(groupId)
        removed.push(groupId)
      }
    }
    return removed
  }

  private lookup(groupId: string): LookupResult {
    const id = toText(groupId)
    const record = this.groups.get(id)
    if (!record) {
      return { code: 'GROUP_NOT_FOUND' }
    }
    if (record.expiresAt <= this.now()) {
      this.groups.delete(id)
      return { code: 'GROUP_EXPIRED' }
    }
    return { record }
  }

  private allocateGroupId(): string {
    for (let attempt = 0; attempt < 1000; attempt += 1) {
      const candidate = toText(this.generateGroupId())
      if (/^\d{6}$/.test(candidate) && !this.groups.has(candidate)) {
        return candidate
      }
    }
    throw new Error('GroupStore could not allocate a unique group id')
  }

  private allocateMessageId(record: GroupRecord): string {
    for (let attempt = 0; attempt < 1000; attempt += 1) {
      const candidate = toText(this.generateMessageId())
      if (candidate && !record.messages.some(message => message.id === candidate)) {
        return candidate
      }
    }
    throw new Error('GroupStore could not allocate a unique message id')
  }

  private toInfo(record: GroupRecord): GroupInfo {
    return {
      id: record.id,
      name: record.name,
      kind: record.kind,
      ownerId: record.ownerId,
      passcode: record.passcode,
      memberCount: record.members.size
    }
  }

  private memberList(record: GroupRecord): GroupMember[] {
    return Array.from(record.members.values()).map(copyMember)
  }

  private messageHistory(record: GroupRecord, limit: number): GroupMessage[] {
    const count = Math.max(0, Math.floor(limit))
    if (count === 0) return []
    return record.messages.slice(-count).map(copyMessage)
  }
}
