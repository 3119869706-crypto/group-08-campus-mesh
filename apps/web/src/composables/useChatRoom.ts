import { computed, ref, shallowRef } from 'vue'
import type { ChatConnectionKind, IceConfigResponse, SignalMessage } from '@campusmesh/shared'
import { getIceConfig } from '../api'
import { SignalingClient, type SignalingStatus } from '../lib/webrtc/signaling-client'
import { WebRtcChatConnection, type ChatConnection } from '../lib/webrtc/webrtc-connection'
import { buildSignalUrl } from '../lib/webrtc/protocol'

/**
 * Issue #11：1v1 私聊房间状态机。
 * 编排 SignalingClient（房间/信令）与 WebRtcChatConnection（DataChannel），
 * 对外暴露房间表单、连接状态、消息列表与发送/离开/重连动作。
 * 完整会话列表与 IndexedDB 持久化在 #12 扩展。
 */

export interface ChatRoomMessage {
  id: string
  self: boolean
  text: string
  ts: number
  status: 'sending' | 'sent' | 'failed'
}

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
  const messages = ref<ChatRoomMessage[]>([])
  const input = ref('')
  const errorMessage = ref('')
  const iceConfig = ref<IceConfigResponse | null>(null)

  const signaling = shallowRef<SignalingClient | null>(null)
  const connection = shallowRef<ChatConnection | null>(null)
  let iceServers: IceConfigResponse['iceServers'] = []

  const inRoom = computed(() => phase.value !== 'idle' && phase.value !== 'error')
  const canSend = computed(() => connKind.value === 'direct' || connKind.value === 'relay')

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

  function handleSignalMessage(msg: SignalMessage) {
    switch (msg.type) {
      case 'hello':
        selfId.value = String(msg.peerId ?? '')
        break
      case 'room:created':
        roomId.value = String(msg.roomId ?? '')
        passcode.value = String(msg.passcode ?? '')
        phase.value = 'waiting'
        // 回填重连上下文：创建者断线重连后自动 room:join 回同一房间
        signaling.value?.setRejoinContext(roomId.value, passcode.value)
        break
      case 'room:joined': {
        roomId.value = String(msg.roomId ?? roomId.value)
        selfId.value = String(msg.selfId ?? selfId.value)
        const peers = (msg.peers ?? []) as string[]
        if (peers.length > 0) {
          peerId.value = peers[0]
          phase.value = 'connected'
          startConnection(false)
        } else {
          // 加入时房间暂无对端，等待 peer-joined
          phase.value = 'waiting'
        }
        break
      }
      case 'room:peer-joined':
        peerId.value = String(msg.peerId ?? '')
        phase.value = 'connected'
        startConnection(true)
        break
      case 'room:peer-left':
        peerId.value = ''
        connKind.value = 'offline'
        errorMessage.value = '对方已离开房间'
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
    })
    conn.onIncoming(text => {
      messages.value.push({ id: uid(), self: false, text, ts: Date.now(), status: 'sent' })
    })
    connection.value = conn
    connKind.value = 'connecting'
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
        // 信令重连后重新协商（发起方重启 ICE，应答方等待 offer）
        if (connection.value instanceof WebRtcChatConnection && peerId.value) {
          void connection.value.restartIce()
        }
      }
    })
    signaling.value = client
    client.connect()
    client.createRoom()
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
  }

  async function sendMessage(text: string) {
    const content = text.trim()
    if (!content || !connection.value) return
    const msg: ChatRoomMessage = { id: uid(), self: true, text: content, ts: Date.now(), status: 'sending' }
    messages.value.push(msg)
    // push 后数组内是响应式代理，必须改代理引用，直接改原始 msg 不会触发视图更新
    const added = messages.value[messages.value.length - 1]
    input.value = ''
    try {
      await connection.value.send(content)
      added.status = 'sent'
    } catch {
      added.status = 'failed'
    }
  }

  async function retryMessage(msg: ChatRoomMessage) {
    if (!connection.value) return
    // 模板 v-for 传入的 msg 已是响应式代理，直接改即可
    msg.status = 'sending'
    try {
      await connection.value.send(msg.text)
      msg.status = 'sent'
    } catch {
      msg.status = 'failed'
    }
  }

  function leaveRoom() {
    signaling.value?.leaveRoom()
    teardownConnection()
    phase.value = 'idle'
    roomId.value = ''
    passcode.value = ''
    peerId.value = ''
    messages.value = []
    connKind.value = 'connecting'
    errorMessage.value = ''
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
    inRoom,
    canSend,
    createRoom,
    joinRoom,
    sendMessage,
    retryMessage,
    leaveRoom,
    loadIceConfig
  }
}
