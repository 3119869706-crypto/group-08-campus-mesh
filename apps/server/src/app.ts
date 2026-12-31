import Fastify from 'fastify'
import cors from '@fastify/cors'
import websocket from '@fastify/websocket'
import { healthRoutes } from './routes/health'
import { authRoutes } from './routes/auth'
import { wallRoutes } from './routes/wall'
import { profileRoutes } from './routes/profile'
import { moderationRoutes } from './routes/moderation'
import { activityRoutes } from './routes/activities'
import { scheduleRoutes } from './routes/schedule'
import { createAiRoutes } from './ai/ai.routes'
import { loadAiConfig } from './config/env'
import { signalingRoutes } from './signaling/ws'
import { groupRoutes } from './groups/ws'
import { createWebrtcConfigRoutes, readTurnConfigFromEnv, type TurnConfig } from './routes/webrtc-config'

export function buildApp(options: { turn?: TurnConfig } = {}) {
  const app = Fastify({ logger: false, bodyLimit: 12 * 1024 * 1024 })
  app.register(cors, { origin: true })
  app.register(websocket)
  app.register(healthRoutes, { prefix: '/api/v1' })
  app.register(authRoutes, { prefix: '/api/v1' })
  app.register(wallRoutes, { prefix: '/api/v1' })
  app.register(profileRoutes, { prefix: '/api/v1' })
  app.register(moderationRoutes, { prefix: '/api/v1' })
  app.register(activityRoutes, { prefix: '/api/v1' })
  app.register(scheduleRoutes, { prefix: '/api/v1' })
  app.register(createAiRoutes(loadAiConfig()), { prefix: '/api/v1' })
  app.register(createWebrtcConfigRoutes(options.turn ?? readTurnConfigFromEnv()), { prefix: '/api/v1' })
  app.register(signalingRoutes)
  app.register(groupRoutes)
  return app
}
