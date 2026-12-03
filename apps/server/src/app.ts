import Fastify from 'fastify'
import cors from '@fastify/cors'
import { healthRoutes } from './routes/health'
import { authRoutes } from './routes/auth'
import { createAiRoutes } from './ai/ai.routes'
import { loadAiConfig } from './config/env'

export function buildApp() {
  const app = Fastify({ logger: false })
  app.register(cors, { origin: true })
  app.register(healthRoutes, { prefix: '/api/v1' })
  app.register(authRoutes, { prefix: '/api/v1' })
  // Issue #13：AI 网关（SSE）。密钥仅在服务端 loadAiConfig 读取。
  app.register(createAiRoutes(loadAiConfig()), { prefix: '/api/v1' })
  return app
}
