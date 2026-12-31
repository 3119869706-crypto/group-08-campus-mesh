import { computed, ref, shallowRef, toRaw } from 'vue'
import type { ChatConnectionKind, IceConfigResponse, SignalMessage } from '@campusmesh/shared'
import { getIceConfig } from '../api'
import { SignalingClient, type SignalingStatus } from '../lib/webrtc/signaling-client'
import { WebRtcChatConnection, type ChatConnection } from '../lib/webrtc/webrtc-connection'
import { buildSignalUrl } from '../lib/webrtc/protocol'
import type { ChatMessage, Conversation, ConversationView } from '../lib/chat/chat-types'
import {
  canRecall,
  decodeEnvelope,
  encodeRecallEnvelope,
  encodeTextEnvelope,
  RECALLED_TEXT
} from '../lib/chat/message-envelope'
import {
  getAllConversations,
  getMessages,
  putConversation,
  putMessage
} from '../lib/chat/db'
import {
  pendingMessages,
  sortConversations,
  sortMessagesByTs,
  toConversationView,
  upsertConversation
} from '../lib/chat/storage-utils'

/**
 * Issue #11 + #12：1v1 私聊房间状态机。
 * #11：编排 SignalingClient（房间/信令）与 WebRtcChatConnection（DataChannel）。
 * #12：IndexedDB 消息与会话持久化、会话列表、失败重试、重连后离线消息补发。
 */

export type RoomPhase = 'idle' | 'creating' | 'waiting' | 'joining' | 'connected' | 'error'

function uid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `m_${Date.now()}_${Math.random().toString(16).slice(2)}`
}

export function useChatRoom() {
  const phase = ref<RoomPhase>('idle')
  const roomId = ref('')
  const passcode = ref('')
  const selfId = ref('')
  const peerId = ref('')
  const connKind = ref<ChatConnectionKind>('connecting')
  const signalingStatus = ref<SignalingStatus>('closed')
  const messages = ref<ChatMessage[]>([])
  const input = ref('')
  const errorMessage = ref('')
  const iceConfig = ref<IceConfigResponse | null>(null)

  // #12 会话列表与历史查看
  const conversations = ref<Conversation[]>([])
  const activeConversationId = ref('')
  /** 选中历史会话但尚未进入实时房间时为 true（只读历史视图） */
  const viewingHistory = ref(false)

  const signaling = shallowRef<SignalingClient | null>(null)
  const connection = shallowRef<ChatConnection | null>(null)
  let iceServers: IceConfigResponse['iceServers'] = []
  let onlineHandler: (() => void) | null = null

  const inRoom = computed(() => phase.value !== 'idle' && phase.value !== 'error')
  const canSend = computed(() => connKind.value === 'direct' || connKind.value === 'relay')
  const conversationViews = computed<ConversationView[]>(() =>
    sortConversations(conversations.value).map(c => toConversationView(c))
  )

  async function loadIceConfig() {
    if (iceConfig.value) return iceConfig.value
    try {
      iceConfig.value = await getIceConfig()
      iceServers = iceConfig.value.iceServers
    } catch {
      // 拉取失败时使用浏览器默认 STUN，保证本机/局域网仍可尝试
      iceServers = [{ urls: ['stun:stun.l.google.com:19302'] }]
    }
    return iceConfig.value
  }

  async function loadConversations() {
    try {
      conversations.value = await getAllConversations()
    } catch {
      conversations.value = []
    }
  }

  async function loadHistory(conversationId: string) {
    try {
      const list = await getMessages(conversationId)
      messages.value = sortMessagesByTs(list)
    } catch {
      messages.value = []
    }
  }

  async function persistMessage(message: ChatMessage) {
    try {
      // IndexedDB 写入走结构化克隆，无法直接克隆 Vue 响应式 Proxy，
      // 必须先 toRaw 解包并浅拷贝为纯对象，否则自己发送的消息会静默落库失败。
      const plain: ChatMessage = { ...toRaw(message) }
      await putMessage(plain)
    } catch (e) {
      // IndexedDB 不可用时仅保留内存态，不阻断聊天；保留告警便于排查
      console.warn('[chat] 消息持久化失败：', e)
    }
  }

  async function upsertConv(patch: Partial<Conversation> & { id: string }) {
    const prev = conversations.value.find(c => c.id === patch.id)
    const next = upsertConversation(prev, patch)
    const idx = conversations.value.findIndex(c => c.id === next.id)
    if (idx >= 0) conversations.value[idx] = next
    else conversations.value.push(next)
    try {
      await putConversation(next)
    } catch {
      /* ignore */
    }
  }

  function handleSignalMessage(msg: SignalMessage) {
    switch (msg.type) {
      case 'hello':
        selfId.value = String(msg.peerId ?? '')
        break
      case 'room:created': {
        roomId.value = String(msg.roomId ?? '')
        passcode.value = String(msg.passcode ?? '')
        activeConversationId.value = roomId.value
        viewingHistory.value = false
        phase.value = 'waiting'
        signaling.value?.setRejoinContext(roomId.value, passcode.value)
        void loadHistory(roomId.value)
        void upsertConv({
          id: roomId.value,
          passcode: passcode.value,
          peerId: '',
          connection: 'connecting',
          lastMessage: '房间已创建，等待对方加入'
        })
        break
      }
      case 'room:joined': {
        roomId.value = String(msg.roomId ?? roomId.value)
        selfId.value = String(msg.selfId ?? selfId.value)
        activeConversationId.value = roomId.value
        viewingHistory.value = false
        const peers = (msg.peers ?? []) as string[]
        void loadHistory(roomId.value)
        if (peers.length > 0) {
          peerId.value = peers[0]
          phase.value = 'connected'
          startConnection(false)
        } else {
          // 加入时房间暂无对端，等待 peer-joined
          phase.value = 'waiting'
        }
        void upsertConv({ id: roomId.value, passcode: passcode.value, peerId: peerId.value, connection: connKind.value })
        break
      }
      case 'room:peer-joined':
        peerId.value = String(msg.peerId ?? '')
        phase.value = 'connected'
        viewingHistory.value = false
        startConnection(true)
        void upsertConv({ id: roomId.value, peerId: peerId.value, connection: connKind.value })
        break
      case 'room:peer-left':
        peerId.value = ''
        connKind.value = 'offline'
        errorMessage.value = '对方已离开房间'
        void upsertConv({ id: roomId.value, peerId: '', connection: 'offline' })
        break
      case 'signal:offer':
        if (connection.value instanceof WebRtcChatConnection && msg.from) {
          void connection.value.handleOffer(msg.payload as RTCSessionDescriptionInit)
        }
        break
      case 'signal:answer':
        if (connection.value instanceof WebRtcChatConnection && msg.from) {
          void connection.value.handleAnswer(msg.payload as RTCSessionDescriptionInit)
        }
        break
      case 'signal:ice':
        if (connection.value instanceof WebRtcChatConnection && msg.from) {
          void connection.value.handleIce(msg.payload as RTCIceCandidateInit)
        }
        break
      case 'error':
        errorMessage.value = String(msg.message ?? '信令错误')
        break
      default:
        break
    }
  }

  /** 标记消息为已撤回并落库；若它是当前会话最后一条，预览同步改为占位文案 */
  async function markMessageRecalled(message: ChatMessage) {
    if (message.recalled) return
    message.recalled = true
    await persistMessage(message)
    const last = messages.value[messages.value.length - 1]
    if (last && last.id === message.id) {
      void upsertConv({
        id: message.conversationId,
        lastMessage: RECALLED_TEXT,
        lastActive: Date.now(),
        connection: connKind.value
      })
    }
  }

  /** 收到对端撤回：按消息 id 匹配本地记录（含历史记录） */
  async function markRemoteRecalled(targetId: string) {
    const target = messages.value.find(m => m.id === targetId)
    if (!target) return
    await markMessageRecalled(target)
  }

  /** DataChannel 入站：信封文本 / 撤回 / 旧版纯文本 */
  function handleIncoming(raw: string) {
    const decoded = decodeEnvelope(raw)
    if (!decoded) return
    if (decoded.type === 'recall') {
      void markRemoteRecalled(decoded.targetId)
      return
    }
    const id = decoded.id ?? uid()
    const ts = decoded.ts ?? Date.now()
    // 稳定 id 去重：重连补发等场景下同一条消息可能重复到达
    if (messages.value.some(m => m.id === id)) return
    const message: ChatMessage = {
      id,
      conversationId: roomId.value,
      self: false,
      text: decoded.text,
      ts,
      status: 'sent'
    }
    messages.value.push(message)
    void persistMessage(message)
    void upsertConv({ id: roomId.value, lastMessage: decoded.text, lastActive: ts, connection: connKind.value })
  }

  function startConnection(initiator: boolean) {
    if (!signaling.value || !peerId.value) return
    connection.value?.dispose()
    const conn = new WebRtcChatConnection(signaling.value, {
      selfId: selfId.value,
      peerId: peerId.value,
      initiator,
      iceServers,
      onRenegotiate: () => {
        if (conn instanceof WebRtcChatConnection) void conn.restartIce()
      }
    })
    conn.onStateChange(kind => {
      connKind.value = kind
      if (roomId.value) void upsertConv({ id: roomId.value, connection: kind })
      // 连接恢复后补发失败/未确认消息
      if ((kind === 'direct' || kind === 'relay') && roomId.value) {
        void flushPending()
      }
    })
    conn.onIncoming(text => {
      handleIncoming(text)
    })
    connection.value = conn
    connKind.value = 'connecting'
  }

  /** 重连恢复后补发该会话内 failed/sending 消息 */
  async function flushPending() {
    if (!connection.value || !roomId.value) return
    const pending = pendingMessages(messages.value)
    for (const m of pending) {
      // 仅补发当前房间、未撤回的消息
      if (m.conversationId !== roomId.value || m.recalled) continue
      m.status = 'sending'
      await persistMessage(m)
      try {
        await connection.value.send(encodeTextEnvelope({ id: m.id, ts: m.ts, text: m.text }))
        m.status = 'sent'
      } catch {
        m.status = 'failed'
      }
      await persistMessage(m)
      void upsertConv({ id: roomId.value, lastMessage: m.text, lastActive: Date.now(), connection: connKind.value })
    }
  }

  function attachOnlineListener() {
    if (onlineHandler || typeof window === 'undefined') return
    onlineHandler = () => {
      // 网络恢复：若信令处于断开/重连中，主动加速重连
      signaling.value?.reconnectNow()
    }
    window.addEventListener('online', onlineHandler)
  }

  async function createRoom() {
    errorMessage.value = ''
    await loadIceConfig()
    teardownConnection()
    phase.value = 'creating'
    const client = new SignalingClient(buildSignalUrl(), {
      onMessage: handleSignalMessage,
      onStatusChange: s => (signalingStatus.value = s),
      onRejoined: () => {
        if (connection.value instanceof WebRtcChatConnection && peerId.value) {
          void connection.value.restartIce()
        }
      }
    })
    signaling.value = client
    client.connect()
    client.createRoom()
    attachOnlineListener()
  }

  async function joinRoom(room: string, code: string) {
    errorMessage.value = ''
    if (!/^\d{6}$/.test(room.trim()) || !/^\d{4}$/.test(code.trim())) {
      errorMessage.value = '请输入 6 位房间号和 4 位口令'
      return
    }
    await loadIceConfig()
    teardownConnection()
    phase.value = 'joining'
    roomId.value = room.trim()
    passcode.value = code.trim()
    activeConversationId.value = roomId.value
    viewingHistory.value = false
    const client = new SignalingClient(buildSignalUrl(), {
      onMessage: handleSignalMessage,
      onStatusChange: s => (signalingStatus.value = s),
      onRejoined: () => {
        if (connection.value instanceof WebRtcChatConnection && peerId.value) {
          void connection.value.restartIce()
        }
      }
    })
    signaling.value = client
    client.connect()
    client.joinRoom(roomId.value, passcode.value)
    attachOnlineListener()
  }

  async function sendMessage(text: string) {
    const content = text.trim()
    if (!content || !connection.value) return
    const message: ChatMessage = {
      id: uid(),
      conversationId: roomId.value,
      self: true,
      text: content,
      ts: Date.now(),
      status: 'sending'
    }
    messages.value.push(message)
    const added = messages.value[messages.value.length - 1]
    input.value = ''
    await persistMessage(added)
    void upsertConv({ id: roomId.value, lastMessage: content, lastActive: message.ts, connection: connKind.value })
    try {
      await connection.value.send(encodeTextEnvelope({ id: message.id, ts: message.ts, text: message.text }))
      added.status = 'sent'
    } catch {
      added.status = 'failed'
    }
    await persistMessage(added)
  }

  async function retryMessage(message: ChatMessage) {
    // 已撤回的消息不再重试/重发
    if (!connection.value || message.recalled) return
    message.status = 'sending'
    await persistMessage(message)
    try {
      await connection.value.send(encodeTextEnvelope({ id: message.id, ts: message.ts, text: message.text }))
      message.status = 'sent'
    } catch {
      message.status = 'failed'
    }
    await persistMessage(message)
  }

  /**
   * 撤回自己的已送达消息（2 分钟内）。
   * 先发撤回信封，成功后再标记本地并落库；发送失败只上报错误，不改变消息状态。
   * @returns 是否撤回成功
   */
  async function recallMessage(message: ChatMessage): Promise<boolean> {
    if (!connection.value || !canRecall(message, Date.now())) return false
    try {
      await connection.value.send(encodeRecallEnvelope({ targetId: message.id, ts: Date.now() }))
    } catch {
      errorMessage.value = '撤回失败，消息未送达，请稍后重试'
      return false
    }
    await markMessageRecalled(message)
    return true
  }

  /** 点击左侧历史会话：先展示本地历史，再尝试用保存的口令重新加入实时房间 */
  async function openConversation(conv: Conversation) {
    // 切换到另一个房间前断开当前连接
    if (roomId.value && roomId.value !== conv.id) {
      teardownConnection()
      phase.value = 'idle'
      peerId.value = ''
      connKind.value = 'connecting'
    }
    activeConversationId.value = conv.id
    roomId.value = conv.id
    passcode.value = conv.passcode
    await loadHistory(conv.id)
    if (conv.passcode) {
      await joinRoom(conv.id, conv.passcode)
    } else {
      // 无口令（理论上不会）：仅只读查看
      viewingHistory.value = true
      phase.value = 'idle'
    }
  }

  /** 从历史只读视图返回创建/加入表单 */
  function backToForm() {
    teardownConnection()
    phase.value = 'idle'
    roomId.value = ''
    passcode.value = ''
    peerId.value = ''
    messages.value = []
    connKind.value = 'connecting'
    errorMessage.value = ''
    viewingHistory.value = false
    activeConversationId.value = ''
  }

  function leaveRoom() {
    if (roomId.value) {
      void upsertConv({ id: roomId.value, connection: 'offline' })
    }
    signaling.value?.leaveRoom()
    teardownConnection()
    phase.value = 'idle'
    roomId.value = ''
    passcode.value = ''
    peerId.value = ''
    messages.value = []
    connKind.value = 'connecting'
    errorMessage.value = ''
    viewingHistory.value = false
    activeConversationId.value = ''
  }

  function teardownConnection() {
    connection.value?.dispose()
    connection.value = null
    signaling.value?.close()
    signaling.value = null
  }

  return {
    phase,
    roomId,
    passcode,
    selfId,
    peerId,
    connKind,
    signalingStatus,
    messages,
    input,
    errorMessage,
    iceConfig,
    conversations,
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
    leaveRoom,
    loadIceConfig
  }
}
