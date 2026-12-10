import { afterEach, describe, expect, it, vi } from 'vitest'
import Fastify from 'fastify'
import type { AiConfig } from '../src/config/env'
import { LlmClient } from '../src/ai/llm-client'
import { AiService } from '../src/ai/ai.service'
import { RateLimiter } from '../src/ai/rate-limit'
import { createAiRoutes } from '../src/ai/ai.routes'

const SECRET = 'sk-secret-123456'

function makeConfig(overrides: Partial<AiConfig> = {}): AiConfig {
  return {
    baseUrl: 'https://llm.test/v1',
    apiKey: SECRET,
    model: 'test-model',
    timeoutMs: 5000,
    firstTokenTimeoutMs: 2000,
    rateLimitPerMin: 10,
    enabled: true,
    ...overrides
  }
}

/** 构造一个返回 OpenAI 风格 SSE 的 mock fetch */
function mockSseFetch(chunks: string[], status = 200) {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const enc = new TextEncoder()
        for (const c of chunks) controller.enqueue(enc.encode(c))
        controller.close()
      }
    })
    return new Response(body, {
      status,
      headers: { 'Content-Type': 'text/event-stream' }
    })
  })
}

function sseChunk(content: string) {
  return `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`
}

async function buildTestApp(config: AiConfig, fetchImpl?: typeof fetch, rateLimit?: number) {
  const limiter = new RateLimiter(rateLimit ?? config.rateLimitPerMin)
  const client = new LlmClient(config, fetchImpl ?? fetch)
  const service = new AiService(config, client, limiter)
  const app = Fastify()
  await app.register(createAiRoutes(config, service))
  return app
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('POST /api/v1/ai/chat', () => {
  it('未配置密钥时返回 503 AI_UNAVAILABLE，且不调用上游', async () => {
    const fetchMock = vi.fn()
    const config = makeConfig({ enabled: false, apiKey: '' })
    const app = await buildTestApp(config, fetchMock)

    const res = await app.inject({
      method: 'POST',
      url: '/ai/chat',
      payload: { messages: [{ role: 'user', content: '你好' }] }
    })

    expect(res.statusCode).toBe(503)
    const body = res.json()
    expect(body.code).toBe('AI_UNAVAILABLE')
    expect(fetchMock).not.toHaveBeenCalled()
    await app.close()
  })

  it('messages 为空或 role 非法时返回 400 INVALID_REQUEST', async () => {
    const app = await buildTestApp(makeConfig())

    const empty = await app.inject({ method: 'POST', url: '/ai/chat', payload: { messages: [] } })
    expect(empty.statusCode).toBe(400)
    expect(empty.json().code).toBe('INVALID_REQUEST')

    const badRole = await app.inject({
      method: 'POST',
      url: '/ai/chat',
      payload: { messages: [{ role: 'systemx', content: 'x' }] }
    })
    expect(badRole.statusCode).toBe(400)
    expect(badRole.json().code).toBe('INVALID_REQUEST')
    await app.close()
  })

  it('超过每分钟限流返回 429 并带 retryAfterMs', async () => {
    const fetchMock = mockSseFetch([sseChunk('ok'), 'data: [DONE]\n\n'])
    const config = makeConfig({ rateLimitPerMin: 2 })
    const app = await buildTestApp(config, fetchMock, 2)

    const payload = { messages: [{ role: 'user', content: 'hi' }] }
    const r1 = await app.inject({ method: 'POST', url: '/ai/chat', payload })
    const r2 = await app.inject({ method: 'POST', url: '/ai/chat', payload })
    const r3 = await app.inject({ method: 'POST', url: '/ai/chat', payload })

    expect(r1.statusCode).toBe(200)
    expect(r2.statusCode).toBe(200)
    expect(r3.statusCode).toBe(429)
    expect(r3.json().code).toBe('AI_RATE_LIMITED')
    expect(typeof r3.json().retryAfterMs).toBe('number')
    await app.close()
  })

  it('正常流式返回 delta 与 [DONE]，并注入内置人设', async () => {
    const fetchMock = mockSseFetch([sseChunk('你好'), sseChunk('，同学'), 'data: [DONE]\n\n'])
    const app = await buildTestApp(makeConfig(), fetchMock)

    const res = await app.inject({
      method: 'POST',
      url: '/ai/chat',
      payload: { messages: [{ role: 'user', content: '帮我写个自我介绍' }] }
    })

    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('text/event-stream')
    expect(res.payload).toContain('"type":"delta"')
    expect(res.payload).toContain('你好')
    expect(res.payload).toContain('，同学')
    expect(res.payload).toContain('[DONE]')

    // 校验发给上游的请求：带 Bearer 密钥、首条为 system 人设
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://llm.test/v1/chat/completions')
    expect((init as RequestInit).headers).toMatchObject({ Authorization: `Bearer ${SECRET}` })
    const sentBody = JSON.parse((init as RequestInit).body as string)
    expect(sentBody.messages[0].role).toBe('system')
    expect(sentBody.messages[0].content).toContain('CampusMesh')
    expect(sentBody.stream).toBe(true)

    await app.close()
  })

  it('上游返回 500 时通过 SSE error 事件降级，连接不崩', async () => {
    const fetchMock = mockSseFetch(['upstream error'], 500)
    const app = await buildTestApp(makeConfig(), fetchMock)

    const res = await app.inject({
      method: 'POST',
      url: '/ai/chat',
      payload: { messages: [{ role: 'user', content: 'hi' }] }
    })

    // 前置校验通过后才写 SSE 头，因此 HTTP 200，错误在事件里
    expect(res.statusCode).toBe(200)
    expect(res.payload).toContain('"type":"error"')
    expect(res.payload).toContain('AI_UPSTREAM_ERROR')
    await app.close()
  })

  it('响应中绝不泄露服务端 API Key', async () => {
    const fetchMock = mockSseFetch([sseChunk('ok'), 'data: [DONE]\n\n'])
    const app = await buildTestApp(makeConfig(), fetchMock)

    const res = await app.inject({
      method: 'POST',
      url: '/ai/chat',
      payload: { messages: [{ role: 'user', content: 'hi' }] }
    })

    expect(res.payload).not.toContain(SECRET)
    await app.close()
  })
})
