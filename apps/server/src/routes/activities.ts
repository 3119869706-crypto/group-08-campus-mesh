import type { FastifyPluginAsync } from 'fastify'
import type { SummaryRequest } from '@campusmesh/shared'
import { ActivitiesUnavailableError, fetchActivities } from '../activities/rss'
import { generateSummary } from '../activities/summary'

export const activityRoutes: FastifyPluginAsync = async (app) => {
  app.get('/activities', async (request, reply) => {
    const query = request.query as { q?: string }
    try {
      const result = await fetchActivities()
      const keyword = query.q?.trim().toLowerCase()
      const items = keyword
        ? result.items.filter(
            (item) =>
              item.title.toLowerCase().includes(keyword) ||
              item.description.toLowerCase().includes(keyword) ||
              item.categories.some((c) => c.toLowerCase().includes(keyword))
          )
        : result.items
      return { ...result, items, total: items.length }
    } catch (error) {
      if (error instanceof ActivitiesUnavailableError) {
        return reply.code(503).send({
          code: 'ACTIVITIES_UNAVAILABLE',
          message: '二课数据源暂不可用，请稍后重试'
        })
      }
      throw error
    }
  })

  app.post('/activities/summaries', async (request, reply) => {
    const body = request.body as Partial<SummaryRequest> | null
    if (!body || typeof body.title !== 'string' || !Array.isArray(body.points)) {
      return reply.code(400).send({ code: 'INVALID_REQUEST', message: '缺少 title 或 points' })
    }
    const points = body.points.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    if (body.title.trim().length === 0 || points.length === 0) {
      return reply.code(400).send({ code: 'INVALID_REQUEST', message: 'title 与 points 不能为空' })
    }
    if (points.length > 20) {
      return reply.code(400).send({ code: 'INVALID_REQUEST', message: 'points 最多 20 条' })
    }
    const target = [500, 800, 1200].includes(body.target ?? 0) ? body.target : 800
    return generateSummary({
      title: body.title,
      meta: typeof body.meta === 'string' ? body.meta : undefined,
      points,
      style: body.style,
      target
    })
  })
}
