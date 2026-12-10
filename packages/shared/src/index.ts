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

// ===== Issue #13：AI 网关前后端共享契约 =====
export type ChatRole = 'system' | 'user' | 'assistant'

export interface ChatMessage {
  role: ChatRole
  content: string
}

/** POST /api/v1/ai/chat 请求体 */
export interface AiChatRequest {
  messages: ChatMessage[]
  /** 内置人设 id，缺省使用默认校园助手 */
  persona?: string
  model?: string
  temperature?: number
  /** 是否流式，默认 true（SSE） */
  stream?: boolean
}

/** SSE 事件块：delta 增量文本 / done 结束 / error 错误 */
export type AiChatChunk =
  | { type: 'delta'; content: string }
  | { type: 'done'; usage?: { promptTokens?: number; completionTokens?: number } }
  | { type: 'error'; code: AiErrorCode; message: string }

export type AiErrorCode =
  | 'INVALID_REQUEST'
  | 'AI_UNAVAILABLE'
  | 'AI_RATE_LIMITED'
  | 'AI_TIMEOUT'
  | 'AI_UPSTREAM_ERROR'

/** 非流式（或写 SSE 头之前）的 JSON 错误响应 */
export interface AiChatErrorBody {
  code: AiErrorCode
  message: string
  retryAfterMs?: number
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
