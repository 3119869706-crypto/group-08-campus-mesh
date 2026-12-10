import type { SignalMessage } from '@campusmesh/shared'
import { buildSignalMessage, nextReconnectDelay, parseSignalMessage } from './protocol'

/**
 * Issue #11：信令 WebSocket 客户端。
 * - 只负责房间管理与 SDP/ICE 转发，不解析消息内容（与服务端 ws.ts 对应）。
 * - 断线自动指数退避重连；若已在房间，重连成功后自动重新 room:join。
 * - 上层通过 onMessage 接收所有事件，通过 onStatusChange 感知连接状态。
 */

export type SignalingStatus = 'connecting' | 'open' | 'reconnecting' | 'closed'

export interface SignalingHandlers {
  onMessage?: (msg: SignalMessage) => void
  onStatusChange?: (status: SignalingStatus) => void
  /** 重连并重新加入房间后触发，上层可据此重建 WebRTC 协商 */
  onRejoined?: () => void
}

export class SignalingClient {
  private ws: WebSocket | null = null
  private url: string
  private handlers: SignalingHandlers
  private manualClose = false
  private attempt = 0
  private reconnectTimer: number | null = null
  private joinContext: { roomId: string; passcode: string } | null = null
  /** 首次 open 前调用 send 会入队，open 后补发，避免握手未完成时丢消息 */
  private pendingQueue: Array<{ type: string; extra: Partial<SignalMessage> }> = []
  private wasOpen = false

  constructor(url: string, handlers: SignalingHandlers = {}) {
    this.url = url
    this.handlers = handlers
  }

  connect(): void {
    this.manualClose = false
    this.openSocket()
  }

  private openSocket(): void {
    this.setStatus(this.attempt === 0 ? 'connecting' : 'reconnecting')
    let ws: WebSocket
    try {
      ws = new WebSocket(this.url)
    } catch {
      this.scheduleReconnect()
      return
    }
    this.ws = ws

    ws.onopen = () => {
      this.attempt = 0
      this.setStatus('open')
      // 重连后若之前在房间，自动重新加入（首次连接由队列补发 join/create，避免重复）
      if (this.wasOpen && this.joinContext) {
        this.send('room:join', { ...this.joinContext })
      }
      this.flushPending()
      this.wasOpen = true
    }

    ws.onmessage = event => {
      const msg = parseSignalMessage(typeof event.data === 'string' ? event.data : String(event.data))
      if (msg) this.handlers.onMessage?.(msg)
      if (msg?.type === 'room:joined' && this.joinContext) {
        this.handlers.onRejoined?.()
      }
    }

    ws.onclose = () => {
      this.ws = null
      if (this.manualClose) {
        this.setStatus('closed')
        return
      }
      this.scheduleReconnect()
    }

    ws.onerror = () => {
      // onclose 会紧随其后触发重连，这里不重复调度
      try {
        ws.close()
      } catch {
        /* ignore */
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.manualClose) return
    this.setStatus('reconnecting')
    const delay = nextReconnectDelay(this.attempt)
    this.attempt += 1
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer)
    this.reconnectTimer = window.setTimeout(() => this.openSocket(), delay)
  }

  private setStatus(status: SignalingStatus): void {
    this.handlers.onStatusChange?.(status)
  }

  send(type: string, extra: Partial<SignalMessage> = {}): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(buildSignalMessage(type, extra)))
    } else if (this.pendingQueue.length < 20) {
      // 握手未完成或重连中：排队，open 后补发
      this.pendingQueue.push({ type, extra })
    }
  }

  private flushPending(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
    const queued = this.pendingQueue.splice(0)
    for (const item of queued) {
      this.ws.send(JSON.stringify(buildSignalMessage(item.type, item.extra)))
    }
  }

  createRoom(): void {
    this.joinContext = null
    this.send('room:create')
  }

  joinRoom(roomId: string, passcode: string): void {
    this.joinContext = { roomId, passcode }
    this.send('room:join', { roomId, passcode })
  }

  /** 创建房间成功后由上层回填，使创建者断线重连后也能自动重新加入 */
  setRejoinContext(roomId: string, passcode: string): void {
    this.joinContext = { roomId, passcode }
  }

  leaveRoom(): void {
    this.joinContext = null
    this.send('room:leave')
  }

  sendOffer(to: string, payload: unknown): void {
    this.send('signal:offer', { to, payload })
  }
  sendAnswer(to: string, payload: unknown): void {
    this.send('signal:answer', { to, payload })
  }
  sendIce(to: string, payload: unknown): void {
    this.send('signal:ice', { to, payload })
  }

  close(): void {
    this.manualClose = true
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    this.joinContext = null
    this.pendingQueue = []
    this.wasOpen = false
    try {
      this.ws?.close()
    } catch {
      /* ignore */
    }
    this.ws = null
    this.setStatus('closed')
  }

  get isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN
  }

  /** 网络恢复时主动触发一次重连（若已连接则无操作），加速断网恢复 */
  reconnectNow(): void {
    if (this.manualClose) return
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return
    }
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.openSocket()
  }
}
