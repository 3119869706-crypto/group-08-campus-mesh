import { randomUUID } from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import type { WebSocket } from 'ws'
import type {
  GroupErrorCode,
  GroupMember,
  GroupServerMessage
} from '@campusmesh/shared'
import { GroupStore } from './store'

interface GroupPeer {
  id: string
  socket: WebSocket
  /** 当前连接加入的群聊/频道：群号 -> 成员 ID */
  memberships: Map<string, string>
}

const ERROR_MESSAGES: Record<GroupErrorCode, string> = {
  INVALID_MESSAGE: '消息格式错误',
  INVALID_NAME: '群名称不合法（1-40 字）',
  INVALID_KIND: '群类型不合法',
  INVALID_OWNER: '创建者身份不合法',
  INVALID_MEMBER: '成员身份不合法',
  INVALID_NICKNAME: '昵称不合法（1-30 字）',
  GROUP_NOT_FOUND: '群聊/频道不存在（服务端重启后内存房间会清空）',
  INVALID_PASSCODE: '群号或口令不正确',
  GROUP_EXPIRED: '群聊/频道已过期（24 小时）',
  GROUP_FULL: '群聊/频道成员已满（最多 100 人）',
  NOT_IN_GROUP: '请先加入群聊/频道',
  FORBIDDEN: '没有权限执行此操作',
  MESSAGE_TOO_LONG: '消息过长（最多 2000 字）',
  MESSAGE_NOT_FOUND: '消息不存在或已过期',
  INTERNAL_ERROR: '服务器内部错误'
}

const CLEANUP_INTERVAL_MS = 60_000

function send(socket: WebSocket, message: GroupServerMessage): void {
  if (socket.readyState === 1) {
    socket.send(JSON.stringify(message))
  }
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

export const groupRoutes: FastifyPluginAsync = async (app) => {
  const store = new GroupStore()
  /** 群号 -> 成员 ID -> 该成员当前在线的连接集合 */
  const online = new Map<string, Map<string, Set<GroupPeer>>>()

  function sendError(socket: WebSocket, code: GroupErrorCode, override?: string): void {
    send(socket, { type: 'error', code, message: override ?? ERROR_MESSAGES[code] })
  }

  function membersWithOnline(groupId: string): GroupMember[] | null {
    const members = store.listMembers(groupId)
    if (!members) return null
    const byMember = online.get(groupId)
    return members.map(member => ({
      ...member,
      online: Boolean(byMember?.get(member.id)?.size)
    }))
  }

  function register(peer: GroupPeer, groupId: string, memberId: string): void {
    let byMember = online.get(groupId)
    if (!byMember) {
      byMember = new Map()
      online.set(groupId, byMember)
    }
    let peers = byMember.get(memberId)
    if (!peers) {
      peers = new Set()
      byMember.set(memberId, peers)
    }
    peers.add(peer)
    peer.memberships.set(groupId, memberId)
  }

  function removePeerFromOnline(peer: GroupPeer, groupId: string): void {
    const memberId = peer.memberships.get(groupId)
    if (!memberId) return
    const byMember = online.get(groupId)
    const peers = byMember?.get(memberId)
    if (peers) {
      peers.delete(peer)
      if (peers.size === 0) byMember?.delete(memberId)
    }
    if (byMember && byMember.size === 0) online.delete(groupId)
    peer.memberships.delete(groupId)
  }

  function removeMemberSockets(groupId: string, memberId: string): void {
    const byMember = online.get(groupId)
    const peers = byMember?.get(memberId)
    if (!byMember || !peers) return
    for (const peer of Array.from(peers)) {
      peer.memberships.delete(groupId)
    }
    byMember.delete(memberId)
    if (byMember.size === 0) online.delete(groupId)
  }

  function broadcast(groupId: string, message: GroupServerMessage, exceptSocket?: WebSocket): void {
    const byMember = online.get(groupId)
    if (!byMember) return
    for (const peers of byMember.values()) {
      for (const peer of peers) {
        if (peer.socket === exceptSocket) continue
        send(peer.socket, message)
      }
    }
  }

  function broadcastMembers(groupId: string, exceptSocket?: WebSocket): void {
    const members = membersWithOnline(groupId)
    if (!members) return
    broadcast(groupId, { type: 'group:members', groupId, members }, exceptSocket)
  }

  function handleDisconnect(peer: GroupPeer): void {
    const groupIds = Array.from(peer.memberships.keys())
    for (const groupId of groupIds) {
      removePeerFromOnline(peer, groupId)
    }
    for (const groupId of groupIds) {
      broadcastMembers(groupId)
    }
  }

  app.get('/ws/group', { websocket: true }, (socket) => {
    const peer: GroupPeer = {
      id: randomUUID(),
      socket,
      memberships: new Map()
    }
    send(socket, { type: 'hello', peerId: peer.id })

    socket.on('message', (raw) => {
      let parsed: unknown
      try {
        parsed = JSON.parse(raw.toString()) as unknown
      } catch {
        sendError(socket, 'INVALID_MESSAGE')
        return
      }
      if (!parsed || typeof parsed !== 'object') {
        sendError(socket, 'INVALID_MESSAGE')
        return
      }
      const message = parsed as Record<string, unknown>

      switch (message.type) {
        case 'group:create': {
          const name = asString(message.name)
          const kind = asString(message.kind)
          const ownerId = asString(message.ownerId)
          const nickname = asString(message.nickname)
          if (name === null || kind === null || ownerId === null || nickname === null) {
            sendError(socket, 'INVALID_MESSAGE')
            return
          }
          if (kind !== 'group' && kind !== 'channel') {
            sendError(socket, 'INVALID_KIND')
            return
          }
          const result = store.create(name, kind, ownerId, nickname)
          if (!result.ok) {
            sendError(socket, result.code)
            return
          }
          register(peer, result.group.id, result.group.ownerId)
          send(socket, {
            type: 'group:created',
            group: result.group,
            messages: []
          })
          return
        }

        case 'group:join': {
          const groupId = asString(message.groupId)
          const passcode = asString(message.passcode)
          const memberId = asString(message.memberId)
          const nickname = asString(message.nickname)
          if (
            groupId === null ||
            passcode === null ||
            memberId === null ||
            nickname === null
          ) {
            sendError(socket, 'INVALID_MESSAGE')
            return
          }
          const existingMemberId = peer.memberships.get(groupId)
          if (existingMemberId && existingMemberId !== memberId) {
            sendError(socket, 'INVALID_MESSAGE', '当前连接已以其他身份加入该群聊/频道')
            return
          }
          const result = store.join(groupId, passcode, memberId, nickname)
          if (!result.ok) {
            sendError(socket, result.code)
            return
          }
          register(peer, result.group.id, memberId)
          const members = membersWithOnline(result.group.id) ?? result.members
          send(socket, {
            type: 'group:joined',
            group: result.group,
            members,
            messages: result.messages,
            role: result.role
          })
          broadcastMembers(result.group.id, socket)
          return
        }

        case 'group:leave': {
          const groupId = asString(message.groupId)
          if (groupId === null) {
            sendError(socket, 'INVALID_MESSAGE')
            return
          }
          const memberId = peer.memberships.get(groupId)
          if (!memberId) {
            sendError(socket, 'NOT_IN_GROUP')
            return
          }
          const result = store.leave(groupId, memberId)
          removePeerFromOnline(peer, groupId)
          if (!result.ok) {
            sendError(socket, result.code)
            return
          }
          // 成员身份属于 memberId 本身：同一成员的其他标签页也一并退出当前群。
          removeMemberSockets(groupId, memberId)
          broadcastMembers(groupId)
          return
        }

        case 'group:message': {
          const groupId = asString(message.groupId)
          const content = asString(message.content)
          if (groupId === null || content === null) {
            sendError(socket, 'INVALID_MESSAGE')
            return
          }
          const memberId = peer.memberships.get(groupId)
          if (!memberId) {
            sendError(socket, 'NOT_IN_GROUP')
            return
          }
          const result = store.addMessage(groupId, memberId, content)
          if (!result.ok) {
            sendError(
              socket,
              result.code,
              result.code === 'FORBIDDEN' ? '频道仅管理员可发言' : undefined
            )
            return
          }
          broadcast(groupId, {
            type: 'group:message',
            groupId,
            message: result.message
          })
          return
        }

        case 'group:recall': {
          const groupId = asString(message.groupId)
          const messageId = asString(message.messageId)
          if (groupId === null || messageId === null) {
            sendError(socket, 'INVALID_MESSAGE')
            return
          }
          const memberId = peer.memberships.get(groupId)
          if (!memberId) {
            sendError(socket, 'NOT_IN_GROUP')
            return
          }
          const result = store.recallMessage(groupId, messageId, memberId)
          if (!result.ok) {
            sendError(
              socket,
              result.code,
              result.code === 'FORBIDDEN' ? '只能撤回自己的消息或由群主/管理员撤回' : undefined
            )
            return
          }
          broadcast(groupId, { type: 'group:recall', groupId, messageId })
          return
        }

        default:
          sendError(socket, 'INVALID_MESSAGE')
      }
    })

    socket.on('close', () => {
      handleDisconnect(peer)
    })

    socket.on('error', () => {
      handleDisconnect(peer)
    })
  })

  const cleanupTimer = setInterval(() => {
    const expiredGroupIds = store.cleanup()
    for (const groupId of expiredGroupIds) {
      const byMember = online.get(groupId)
      if (!byMember) continue
      for (const peers of byMember.values()) {
        for (const peer of peers) {
          peer.memberships.delete(groupId)
          sendError(peer.socket, 'GROUP_EXPIRED')
        }
      }
      online.delete(groupId)
    }
  }, CLEANUP_INTERVAL_MS)
  cleanupTimer.unref()

  app.addHook('onClose', async () => {
    clearInterval(cleanupTimer)
  })
}
