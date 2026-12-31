import type { ChatMessage } from '@campusmesh/shared'
import type { AiConfig } from '../config/env'

/**
 * OpenAI 兼容 LLM 客户端（Issue #13）。
 * - 仅在服务端使用，携带 Authorization: Bearer <key>
 * - 支持 SSE 流式（stream=true）与一次性返回（stream=false）
 * - 超时由 AbortController 控制；fetch 可注入，便于单测 mock
 */

export interface StreamChatOptions {
  model?: string
  temperature?: number
  signal?: AbortSignal
}

export interface StreamDelta {
  content: string
  /** 上游结束时回传的用量（若有） */
  usage?: { promptTokens?: number; completionTokens?: number }
}

export class LlmClient {
  constructor(
    private readonly config: AiConfig,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  private buildBody(messages: ChatMessage[], opts: StreamChatOptions, stream: boolean) {
    return {
      model: opts.model ?? this.config.model,
      messages,
      temperature: opts.temperature ?? 0.7,
      stream,
      ...(stream ? { stream_options: { include_usage: true } } : {})
    }
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.config.apiKey}`,
      ...(this.config.sessionId ? { 'x-opencode-session': this.config.sessionId } : {})
    }
  }

  /** 流式对话：async generator 逐段 yield 文本增量 */
  async *streamChat(
    messages: ChatMessage[],
    opts: StreamChatOptions = {}
  ): AsyncGenerator<StreamDelta, void, unknown> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs)
    // 若外部 signal 触发，联动取消内部请求
    opts.signal?.addEventListener('abort', () => controller.abort(), { once: true })

    let res: Response
    try {
      res = await this.fetchImpl(`${this.config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(this.buildBody(messages, opts, true)),
        signal: controller.signal
      })
    } catch (err) {
      clearTimeout(timer)
      if (err instanceof Error && err.name === 'AbortError') {
        throw new LlmTimeoutError('LLM 请求超时')
      }
      throw new LlmUpstreamError(`无法连接 LLM 服务：${(err as Error).message}`)
    }

    if (!res.ok || !res.body) {
      clearTimeout(timer)
      const text = await res.text().catch(() => '')
      throw new LlmUpstreamError(`LLM 上游返回 ${res.status}：${text.slice(0, 300)}`)
    }

    try {
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let usage: StreamDelta['usage']

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const rawLine of lines) {
          const line = rawLine.trim()
          if (!line.startsWith('data:')) continue
          const data = line.slice(5).trim()
          if (data === '[DONE]') {
            return
          }
          try {
            const json = JSON.parse(data) as {
              choices?: Array<{ delta?: { content?: string } }>
              usage?: { prompt_tokens?: number; completion_tokens?: number }
            }
            const content = json.choices?.[0]?.delta?.content
            if (content) yield { content }
            if (json.usage) {
              usage = {
                promptTokens: json.usage.prompt_tokens,
                completionTokens: json.usage.completion_tokens
              }
            }
          } catch {
            // 忽略心跳/不完整 JSON 行
          }
        }
      }
      if (usage) yield { content: '', usage }
    } catch (err) {
      if (err instanceof LlmTimeoutError || err instanceof LlmUpstreamError) throw err
      if (err instanceof Error && err.name === 'AbortError') throw new LlmTimeoutError('LLM 流式读取超时')
      throw new LlmUpstreamError(`读取 LLM 流失败：${(err as Error).message}`)
    } finally {
      clearTimeout(timer)
    }
  }

  /** 非流式对话（降级/测试用） */
  async chat(messages: ChatMessage[], opts: StreamChatOptions = {}): Promise<string> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs)
    opts.signal?.addEventListener('abort', () => controller.abort(), { once: true })
    try {
      const res = await this.fetchImpl(`${this.config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(this.buildBody(messages, opts, false)),
        signal: controller.signal
      })
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        throw new LlmUpstreamError(`LLM 上游返回 ${res.status}：${text.slice(0, 300)}`)
      }
      const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> }
      return json.choices?.[0]?.message?.content ?? ''
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw new LlmTimeoutError('LLM 请求超时')
      throw err
    } finally {
      clearTimeout(timer)
    }
  }
}

export class LlmTimeoutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LlmTimeoutError'
  }
}

export class LlmUpstreamError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LlmUpstreamError'
  }
}
