import type { AiChatChunk, AiChatRequest, AiErrorCode } from '@campusmesh/shared'

/**
 * Issue #14：调用 #13 的 POST /api/v1/ai/chat（SSE 流式）。
 * - 成功：逐块回调 onDelta，收到 done 事件回调 onDone。
 * - 前置错误（400/429/503，写 SSE 头之前）：响应是普通 JSON，抛出 AiClientError。
 * - 流中错误：服务端下发 type=error 事件，回调 onError 并 reject。
 */

const BASE = import.meta.env.VITE_API_BASE ?? '/api/v1'

export interface AiDoneUsage {
  promptTokens?: number
  completionTokens?: number
}

export class AiClientError extends Error {
  code: AiErrorCode | 'NETWORK_ERROR' | 'HTTP_ERROR'
  status?: number
  retryAfterMs?: number

  constructor(
    code: AiClientError['code'],
    message: string,
    opts?: { status?: number; retryAfterMs?: number }
  ) {
    super(message)
    this.name = 'AiClientError'
    this.code = code
    this.status = opts?.status
    this.retryAfterMs = opts?.retryAfterMs
  }
}

export interface StreamAiChatHandlers {
  onDelta?: (content: string) => void
  onDone?: (usage?: AiDoneUsage) => void
  onError?: (code: AiErrorCode, message: string) => void
}

/** 解析单行 SSE：返回 data 负载字符串（去掉 `data:` 前缀与首尾空白），非 data 行返回 null */
export function parseSseDataLine(line: string): string | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith('data:')) return null
  return trimmed.slice(5).trim()
}

function tryParseChunk(raw: string): AiChatChunk | null {
  if (raw === '[DONE]') return null // 结束哨兵，不产生业务 chunk
  try {
    const obj = JSON.parse(raw) as AiChatChunk
    if (obj && typeof obj === 'object' && 'type' in obj) return obj
    return null
  } catch {
    return null
  }
}

/**
 * 把一段 SSE 文本缓冲按事件（空行分隔）切分。
 * 最后一段可能不完整，作为 rest 返回，由调用方拼接到下一次读取。
 */
export function parseSseBuffer(buffer: string): { chunks: AiChatChunk[]; rest: string } {
  const chunks: AiChatChunk[] = []
  const normalized = buffer.replace(/\r\n/g, '\n')
  const parts = normalized.split('\n\n')
  const rest = parts.pop() ?? ''
  for (const part of parts) {
    const dataLines = part
      .split('\n')
      .map(parseSseDataLine)
      .filter((x): x is string => x !== null)
    if (dataLines.length === 0) continue
    const chunk = tryParseChunk(dataLines.join('\n'))
    if (chunk) chunks.push(chunk)
  }
  return { chunks, rest }
}

export interface StreamOptions {
  signal?: AbortSignal
  /** 覆盖默认 base（测试/多环境） */
  base?: string
}

/**
 * 发起流式对话。流正常结束（reader done）时 resolve；
 * 收到流内 error 事件或前置 HTTP 错误时 reject AiClientError。
 */
export async function streamAiChat(
  request: AiChatRequest,
  handlers: StreamAiChatHandlers = {},
  options: StreamOptions = {}
): Promise<void> {
  const base = options.base ?? BASE
  let res: Response
  try {
    res = await fetch(`${base}/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(request),
      signal: options.signal
    })
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err
    throw new AiClientError('NETWORK_ERROR', '无法连接 AI 服务，请检查网络或代理后重试。')
  }

  // 写 SSE 头之前的错误：普通 JSON
  if (!res.ok || !res.body) {
    type ErrorBody = { code?: AiErrorCode; message?: string; retryAfterMs?: number }
    let payload: ErrorBody | null = null
    try {
      payload = (await res.json()) as ErrorBody
    } catch {
      payload = null
    }
    const code = (payload?.code as AiErrorCode | undefined) ?? 'HTTP_ERROR'
    throw new AiClientError(code, payload?.message ?? `AI 服务请求失败（${res.status}）`, {
      status: res.status,
      retryAfterMs: payload?.retryAfterMs
    })
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let streamError: AiClientError | null = null

  const handleChunk = (chunk: AiChatChunk) => {
    if (chunk.type === 'delta') {
      handlers.onDelta?.(chunk.content)
    } else if (chunk.type === 'done') {
      handlers.onDone?.(chunk.usage)
    } else if (chunk.type === 'error') {
      streamError = new AiClientError(chunk.code, chunk.message)
      handlers.onError?.(chunk.code, chunk.message)
    }
  }

  try {
    let reading = true
    while (reading) {
      const { done, value } = await reader.read()
      if (done) {
        reading = false
        break
      }
      buffer += decoder.decode(value, { stream: true })
      const { chunks, rest } = parseSseBuffer(buffer)
      buffer = rest
      for (const chunk of chunks) handleChunk(chunk)
      if (streamError) {
        reading = false
        break
      }
    }
    buffer += decoder.decode()
    if (buffer.trim()) {
      const { chunks } = parseSseBuffer(buffer + '\n\n')
      for (const chunk of chunks) handleChunk(chunk)
    }
  } finally {
    reader.releaseLock()
  }

  if (streamError) throw streamError
}
