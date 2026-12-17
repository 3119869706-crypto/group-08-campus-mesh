import type { AiChatRequest, AiChatChunk, ChatMessage } from '@campusmesh/shared'
import type { AiConfig } from '../config/env'
import { LlmClient, LlmTimeoutError, LlmUpstreamError, type StreamDelta } from './llm-client'
import { RateLimiter } from './rate-limit'
import { getPersona } from './personas'

export type AiServiceErrorKind =
  | 'INVALID_REQUEST'
  | 'AI_UNAVAILABLE'
  | 'AI_RATE_LIMITED'
  | 'AI_TIMEOUT'
  | 'AI_UPSTREAM_ERROR'

export class AiServiceError extends Error {
  constructor(
    public readonly kind: AiServiceErrorKind,
    message: string,
    public readonly retryAfterMs?: number
  ) {
    super(message)
    this.name = 'AiServiceError'
  }
}

const MAX_MESSAGES = 30
const MAX_CONTENT_LEN = 8000

/** 校验请求体，返回规范化后的消息列表（注入人设 system prompt） */
export function validateAndPrepare(req: AiChatRequest): { messages: ChatMessage[]; personaId: string } {
  if (!req || !Array.isArray(req.messages) || req.messages.length === 0) {
    throw new AiServiceError('INVALID_REQUEST', 'messages 必须是非空数组')
  }
  if (req.messages.length > MAX_MESSAGES) {
    throw new AiServiceError('INVALID_REQUEST', `单次最多 ${MAX_MESSAGES} 条消息`)
  }

  const cleaned: ChatMessage[] = []
  for (const m of req.messages) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant' && m.role !== 'system')) {
      throw new AiServiceError('INVALID_REQUEST', '消息 role 非法，仅支持 system/user/assistant')
    }
    if (typeof m.content !== 'string' || m.content.trim().length === 0) {
      throw new AiServiceError('INVALID_REQUEST', '消息 content 不能为空字符串')
    }
    if (m.content.length > MAX_CONTENT_LEN) {
      throw new AiServiceError('INVALID_REQUEST', `单条消息不能超过 ${MAX_CONTENT_LEN} 字`)
    }
    cleaned.push({ role: m.role, content: m.content })
  }

  const customPrompt = typeof req.personaPrompt === 'string' ? req.personaPrompt.trim() : ''
  if (customPrompt.length > 2000) {
    throw new AiServiceError('INVALID_REQUEST', 'personaPrompt 最多 2000 字')
  }
  const persona = customPrompt
    ? { id: 'custom', label: '自定义人设', systemPrompt: customPrompt }
    : getPersona(req.persona)
  const hasSystem = cleaned.some((m) => m.role === 'system')
  const messages: ChatMessage[] = hasSystem
    ? cleaned
    : [{ role: 'system', content: persona.systemPrompt }, ...cleaned]

  return { messages, personaId: persona.id }
}

export class AiService {
  private readonly limiter: RateLimiter
  private readonly client: LlmClient

  constructor(
    private readonly config: AiConfig,
    client?: LlmClient,
    limiter?: RateLimiter
  ) {
    this.client = client ?? new LlmClient(config)
    this.limiter = limiter ?? new RateLimiter(config.rateLimitPerMin)
  }

  resetRateLimit(): void {
    this.limiter.reset()
  }

  /**
   * 流式对话。首次 next() 会执行前置校验（参数/限流/可用性），
   * 前置失败抛 AiServiceError，由路由在写 SSE 头之前转成普通 JSON 状态码；
   * 进入流之后的上游错误通过 error 事件下发，不中断 HTTP 连接，普通聊天不受影响。
   */
  async *streamChat(req: AiChatRequest, rateKey: string): AsyncGenerator<AiChatChunk, void, unknown> {
    const { messages } = validateAndPrepare(req)

    if (!this.config.enabled) {
      throw new AiServiceError('AI_UNAVAILABLE', 'AI 服务未配置密钥，当前不可用；普通聊天不受影响')
    }

    const limit = this.limiter.check(rateKey)
    if (!limit.allowed) {
      throw new AiServiceError('AI_RATE_LIMITED', '请求过于频繁，请稍后再试', limit.retryAfterMs)
    }

    const abort = new AbortController()
    const iterator = this.client.streamChat(messages, {
      model: req.model,
      temperature: typeof req.temperature === 'number' ? req.temperature : undefined,
      signal: abort.signal
    })

    let firstToken = true
    let usage: { promptTokens?: number; completionTokens?: number } | undefined

    try {
      while (true) {
        const timeoutMs = firstToken ? this.config.firstTokenTimeoutMs : this.config.timeoutMs
        let timer: NodeJS.Timeout | undefined
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new LlmTimeoutError(firstToken ? '首 token 响应超时' : 'AI 响应超时')),
            timeoutMs
          )
        })

        const nextPromise = iterator.next()
        // 超时后底层 next 仍可能 reject，吞掉避免 unhandled rejection
        nextPromise.catch(() => undefined)

        let result: IteratorResult<StreamDelta>
        try {
          result = await Promise.race([nextPromise, timeoutPromise])
        } finally {
          if (timer) clearTimeout(timer)
        }

        if (result.done) break
        const delta = result.value
        if (delta.content) {
          firstToken = false
          yield { type: 'delta', content: delta.content }
        }
        if (delta.usage) usage = delta.usage
      }

      yield { type: 'done', usage }
    } catch (err) {
      abort.abort()
      if (err instanceof LlmTimeoutError) {
        yield { type: 'error', code: 'AI_TIMEOUT', message: 'AI 响应超时，请稍后重试' }
        return
      }
      if (err instanceof LlmUpstreamError) {
        yield { type: 'error', code: 'AI_UPSTREAM_ERROR', message: 'AI 上游服务异常，请稍后重试' }
        return
      }
      yield { type: 'error', code: 'AI_UPSTREAM_ERROR', message: 'AI 服务异常，请稍后重试' }
    }
  }
}
