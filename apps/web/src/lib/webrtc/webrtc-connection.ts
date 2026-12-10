import type { ChatConnectionKind, IceServerConfig } from '@campusmesh/shared'
import type { SignalingClient } from './signaling-client'
import { classifyCandidatePair, extractSelectedPair } from './ice-classify'

/**
 * Issue #11：基于 WebRTC DataChannel 的 1v1 聊天连接。
 * - 信令（Offer/Answer/ICE）通过 SignalingClient 转发，服务端不接触消息内容。
 * - DataChannel 上收发文本；ICE 候选对判定直连/中继（relay 即 TURN）。
 * - ICE disconnected/failed 时做 ICE restart 重协商；DataChannel 未 open 时消息入队，open 后补发。
 * - 应用层心跳：定期 ping，超时未收到 pong 判定连接异常并触发重连。
 */

export interface ChatConnection {
  readonly kind: ChatConnectionKind
  send(text: string): Promise<void>
  onIncoming(cb: (text: string) => void): void
  onStateChange(cb: (kind: ChatConnectionKind) => void): void
  dispose(): void
}

export interface WebRtcConnectionOptions {
  /** 本端在房间内的 peerId（由 room:joined/hello 获得） */
  selfId: string
  /** 对端 peerId */
  peerId: string
  /** 是否为发起方（房间创建者 A 负责 createOffer） */
  initiator: boolean
  iceServers: IceServerConfig[]
  /** 信令重连后需要重新协商时回调（由上层触发 ICE restart） */
  onRenegotiate?: () => void
}

const HEARTBEAT_INTERVAL_MS = 5000
const HEARTBEAT_TIMEOUT_MS = 8000
const DC_LABEL = 'chat'

export class WebRtcChatConnection implements ChatConnection {
  kind: ChatConnectionKind = 'connecting'
  private pc: RTCPeerConnection
  private dc: RTCDataChannel | null = null
  private signaling: SignalingClient
  private opts: WebRtcConnectionOptions
  private incomingCb: (text: string) => void = () => {}
  private stateCb: (kind: ChatConnectionKind) => void = () => {}
  private sendQueue: string[] = []
  private disposed = false
  private heartbeatTimer: number | null = null
  private heartbeatTimeout: number | null = null
  private lastPongAt = Date.now()
  private restarting = false

  constructor(signaling: SignalingClient, opts: WebRtcConnectionOptions) {
    this.signaling = signaling
    this.opts = opts
    this.pc = new RTCPeerConnection({ iceServers: opts.iceServers })
    this.setupPeerConnection()
    if (opts.initiator) {
      // 发起方创建 DataChannel 并发起协商
      this.dc = this.pc.createDataChannel(DC_LABEL, { ordered: true })
      this.setupDataChannel(this.dc)
      void this.negotiate()
    }
    this.startHeartbeat()
  }

  private setupPeerConnection(): void {
    this.pc.onicecandidate = event => {
      if (event.candidate) {
        this.signaling.sendIce(this.opts.peerId, event.candidate.toJSON())
      }
    }

    this.pc.oniceconnectionstatechange = () => {
      const state = this.pc.iceConnectionState
      if (state === 'connected' || state === 'completed') {
        void this.detectKind()
        this.setKind('direct') // 先置直连，detectKind 若发现 relay 会纠正
        this.flushQueue()
      } else if (state === 'disconnected') {
        this.setKind('reconnecting')
      } else if (state === 'failed') {
        this.setKind('reconnecting')
        void this.restartIce()
      } else if (state === 'closed') {
        this.setKind('offline')
      }
    }

    this.pc.ondatachannel = event => {
      this.dc = event.channel
      this.setupDataChannel(this.dc)
    }

    this.pc.onconnectionstatechange = () => {
      if (this.pc.connectionState === 'failed') {
        void this.restartIce()
      }
    }
  }

  private setupDataChannel(dc: RTCDataChannel): void {
    dc.onopen = () => {
      this.lastPongAt = Date.now()
      this.flushQueue()
    }
    dc.onclose = () => {
      // 通道关闭不立即判离线，ICE 层会触发重连；若已 dispose 则忽略
    }
    dc.onmessage = event => {
      const data = typeof event.data === 'string' ? event.data : ''
      if (data === 'pong') {
        this.lastPongAt = Date.now()
        return
      }
      if (data === 'ping') {
        dc.send('pong')
        return
      }
      if (data) this.incomingCb(data)
    }
  }

  /** 发起方：创建 Offer 并通过信令发送 */
  async negotiate(): Promise<void> {
    if (this.disposed) return
    try {
      const offer = await this.pc.createOffer()
      await this.pc.setLocalDescription(offer)
      this.signaling.sendOffer(this.opts.peerId, this.pc.localDescription?.toJSON())
    } catch (err) {
      console.error('createOffer failed', err)
    }
  }

  /** 应答方：收到 Offer 后设置远端描述并回 Answer */
  async handleOffer(sdp: RTCSessionDescriptionInit): Promise<void> {
    if (this.disposed) return
    try {
      await this.pc.setRemoteDescription(sdp)
      const answer = await this.pc.createAnswer()
      await this.pc.setLocalDescription(answer)
      this.signaling.sendAnswer(this.opts.peerId, this.pc.localDescription?.toJSON())
    } catch (err) {
      console.error('handleOffer failed', err)
    }
  }

  /** 发起方：收到 Answer */
  async handleAnswer(sdp: RTCSessionDescriptionInit): Promise<void> {
    if (this.disposed) return
    try {
      await this.pc.setRemoteDescription(sdp)
    } catch (err) {
      console.error('handleAnswer failed', err)
    }
  }

  async handleIce(candidate: RTCIceCandidateInit): Promise<void> {
    if (this.disposed) return
    try {
      await this.pc.addIceCandidate(candidate)
    } catch (err) {
      // 候选早于 remote description 时可能失败，浏览器会在 setRemoteDescription 后补处理
      console.warn('addIceCandidate failed', err)
    }
  }

  /** ICE restart：重新协商以恢复连接（发起方主导） */
  async restartIce(): Promise<void> {
    if (this.restarting || this.disposed || !this.opts.initiator) return
    this.restarting = true
    this.setKind('reconnecting')
    try {
      const offer = await this.pc.createOffer({ iceRestart: true })
      await this.pc.setLocalDescription(offer)
      this.signaling.sendOffer(this.opts.peerId, this.pc.localDescription?.toJSON())
    } catch (err) {
      console.error('ICE restart failed', err)
    } finally {
      this.restarting = false
    }
  }

  private async detectKind(): Promise<void> {
    try {
      const stats = await this.pc.getStats()
      const pair = extractSelectedPair(stats as unknown as Map<string, { type: string; selected?: boolean; nominated?: boolean; localCandidateId?: string; remoteCandidateId?: string }>)
      const kind = classifyCandidatePair(pair)
      this.setKind(kind)
    } catch {
      /* 统计不可用时保持 direct 乐观状态 */
    }
  }

  private startHeartbeat(): void {
    this.heartbeatTimer = window.setInterval(() => {
      if (this.dc?.readyState === 'open') {
        try {
          this.dc.send('ping')
        } catch {
          /* ignore */
        }
      }
      if (Date.now() - this.lastPongAt > HEARTBEAT_TIMEOUT_MS) {
        this.setKind('reconnecting')
        void this.restartIce()
      }
    }, HEARTBEAT_INTERVAL_MS)
  }

  private flushQueue(): void {
    if (!this.dc || this.dc.readyState !== 'open') return
    while (this.sendQueue.length > 0) {
      const text = this.sendQueue.shift() as string
      try {
        this.dc.send(text)
      } catch {
        this.sendQueue.unshift(text)
        break
      }
    }
  }

  async send(text: string): Promise<void> {
    if (this.disposed) throw new Error('连接已关闭')
    if (this.dc && this.dc.readyState === 'open') {
      this.dc.send(text)
      return
    }
    // 通道未开：入队等待 open 后补发；若长时间未开则 reject 供上层标记失败重试
    this.sendQueue.push(text)
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        const idx = this.sendQueue.indexOf(text)
        if (idx >= 0) this.sendQueue.splice(idx, 1)
        reject(new Error('DataChannel 未就绪，消息未送达'))
      }, 8000)
      const check = window.setInterval(() => {
        if (this.dc?.readyState === 'open') {
          window.clearTimeout(timer)
          window.clearInterval(check)
          resolve()
        }
      }, 100)
    })
  }

  onIncoming(cb: (text: string) => void): void {
    this.incomingCb = cb
  }

  onStateChange(cb: (kind: ChatConnectionKind) => void): void {
    this.stateCb = cb
  }

  private setKind(kind: ChatConnectionKind): void {
    if (this.kind === kind) return
    this.kind = kind
    this.stateCb(kind)
  }

  dispose(): void {
    this.disposed = true
    if (this.heartbeatTimer) window.clearInterval(this.heartbeatTimer)
    if (this.heartbeatTimeout) window.clearTimeout(this.heartbeatTimeout)
    try {
      this.dc?.close()
    } catch {
      /* ignore */
    }
    try {
      this.pc.close()
    } catch {
      /* ignore */
    }
  }
}
