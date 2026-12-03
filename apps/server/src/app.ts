import Fastify from 'fastify'
import cors from '@fastify/cors'
import { healthRoutes } from './routes/health'
import { authRoutes } from './routes/auth'
import { wallRoutes } from './routes/wall'
import { moderationRoutes } from './routes/moderation'

export function buildApp() {
  const app = Fastify({ logger: false })
  app.register(cors, { origin: true })
  app.register(healthRoutes, { prefix: '/api/v1' })
  app.register(authRoutes, { prefix: '/api/v1' })
  app.register(wallRoutes, { prefix: '/api/v1' })
  app.register(moderationRoutes, { prefix: '/api/v1' })
  return app
}
