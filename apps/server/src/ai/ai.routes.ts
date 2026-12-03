import type { FastifyPluginAsync } from 'fastify'
import type { AiChatChunk, AiChatRequest } from '@campusmesh/shared'
import type { AiConfig } from '../config/env'
import { AiService, AiServiceError } from './ai.service'

/**
 * POST /api/v1/ai/chat （Issue #13：SSE 流式对话）
 * - 写 SSE 头之前的错误（400/429/503）返回普通 JSON，前端可直接按状态码处理
 * - 流式过程中的错误以 SSE error 事件下发，连接保持，不影响普通聊天
 */
export function createAiRoutes(config: AiConfig, service?: AiService): FastifyPluginAsync {
  const aiService = service ?? new AiService(config)

  return async (app) => {
    app.post<{ Body: AiChatRequest }>('/ai/chat', async (request, reply) => {
      const body = (request.body ?? {}) as AiChatRequest
      // TODO: 接入匿名身份 JWT 后改用 request.user.anonId 作为限流键
      const rateKey = request.ip

      const generator = aiService.streamChat(body, rateKey)

      // 先驱动到第一个事件，以执行前置校验（参数/限流/可用性）
      let first: IteratorResult<AiChatChunk>
      try {
        first = await generator.next()
      } catch (err) {
        if (err instanceof AiServiceError) {
          const status =
            err.kind === 'INVALID_REQUEST' ? 400 : err.kind === 'AI_RATE_LIMITED' ? 429 : 503
          return reply.code(status).send({
            code: err.kind,
            message: err.message,
            ...(err.retryAfterMs ? { retryAfterMs: err.retryAfterMs } : {})
          })
        }
        app.log.error(err)
        return reply.code(500).send({ code: 'AI_UPSTREAM_ERROR', message: 'AI 服务内部错误' })
      }

      // 前置校验通过，开始 SSE
      reply.hijack()
      const raw = reply.raw
      raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      })

      const writeChunk = (chunk: AiChatChunk) => {
        raw.write(`data: ${JSON.stringify(chunk)}\n\n`)
      }

      try {
        if (!first.done) {
          writeChunk(first.value)
          let next = await generator.next()
          while (!next.done) {
            writeChunk(next.value)
            next = await generator.next()
          }
        }
        raw.write('data: [DONE]\n\n')
      } catch (err) {
        app.log.error(err)
        raw.write(
          `data: ${JSON.stringify({
            type: 'error',
            code: 'AI_UPSTREAM_ERROR',
            message: '流式响应中断，请重试'
          } satisfies AiChatChunk)}\n\n`
        )
      } finally {
        raw.end()
      }
    })
  }
}
