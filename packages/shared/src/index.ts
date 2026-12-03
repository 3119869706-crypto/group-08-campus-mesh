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
