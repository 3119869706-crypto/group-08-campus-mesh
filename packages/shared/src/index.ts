export interface AnonymousIdentity {
  anonId: string
  nickname: string
  token: string
  expiresIn: number
}

export interface HealthStatus {
  status: 'ok'
  time: string
}

export interface ApiError {
  code: string
  message: string
  requestId?: string
}

// ===== Issue #11：WebRTC 1v1 私聊与 DataChannel 共享契约 =====

/** 信令 WebSocket 消息（与服务端 signaling/ws.ts 约定一致） */
export interface SignalMessage {
  type: string
  roomId?: string
  passcode?: string
  from?: string
  to?: string
  selfId?: string
  peerId?: string
  peers?: string[]
  payload?: unknown
  code?: string
  message?: string
  ts?: number
}

export interface IceServerConfig {
  urls: string | string[]
  username?: string
  credential?: string
}

/** GET /api/v1/webrtc/ice-config 响应 */
export interface IceConfigResponse {
  iceServers: IceServerConfig[]
  /** 是否配置了 TURN 中继 */
  turnConfigured: boolean
}

/** 私聊连接状态：连接中 / 直连 / 中继 / 重连中 / 离线 */
export type ChatConnectionKind = 'connecting' | 'direct' | 'relay' | 'reconnecting' | 'offline'
