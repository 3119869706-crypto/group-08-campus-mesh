import Fastify from 'fastify'
import cors from '@fastify/cors'
import websocket from '@fastify/websocket'
import { healthRoutes } from './routes/health'
import { authRoutes } from './routes/auth'
import { createAiRoutes } from './ai/ai.routes'
import { loadAiConfig } from './config/env'
import { signalingRoutes } from './signaling/ws'
import { createWebrtcConfigRoutes, readTurnConfigFromEnv, type TurnConfig } from './routes/webrtc-config'

export function buildApp(options: { turn?: TurnConfig } = {}) {
  const app = Fastify({ logger: false })
  app.register(cors, { origin: true })
  app.register(websocket)
  app.register(healthRoutes, { prefix: '/api/v1' })
  app.register(authRoutes, { prefix: '/api/v1' })
  // Issue #13：AI 网关（SSE）。密钥仅在服务端 loadAiConfig 读取。
  app.register(createAiRoutes(loadAiConfig()), { prefix: '/api/v1' })
  app.register(createWebrtcConfigRoutes(options.turn ?? readTurnConfigFromEnv()), { prefix: '/api/v1' })
  app.register(signalingRoutes)
  return app
}
