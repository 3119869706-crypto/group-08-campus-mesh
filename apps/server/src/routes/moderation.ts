import type { FastifyPluginAsync, FastifyReply } from 'fastify'
import type { ReportStatus } from '@campusmesh/shared'
import { detectSensitive, listAudit, listReports, resolveReport } from '../store'

function notAuthenticated(reply: FastifyReply) {
  return reply.code(401).send({ code: 'NOT_AUTHENTICATED', message: '请先创建匿名身份' })
}

export const moderationRoutes: FastifyPluginAsync = async (app) => {
  // 实时敏感词检测（前端输入时调用，只检测不拦截）
  app.post<{ Body: { text?: string } }>('/moderation/check', async (request) => {
    return detectSensitive((request.body?.text ?? '').trim())
  })

  // 举报列表（管理端）
  app.get<{ Querystring: { status?: string } }>('/reports', async (request) => {
    const status = request.query.status as ReportStatus | undefined
    return { items: listReports(status) }
  })

  // 处理举报
  app.post<{
    Params: { id: string }
    Body: { action?: 'hide' | 'restore' | 'dismiss'; actor?: string }
  }>('/reports/:id/resolve', async (request, reply) => {
    const { action, actor } = request.body ?? {}
    if (!actor) return notAuthenticated(reply)
    if (!action || !['hide', 'restore', 'dismiss'].includes(action)) {
      return reply.code(400).send({ code: 'INVALID_ACTION', message: '无效的处理动作' })
    }
    try {
      const report = resolveReport(Number(request.params.id), action, actor)
      return report
    } catch (e) {
      if (e instanceof Error && e.message === 'REPORT_NOT_FOUND') {
        return reply.code(404).send({ code: 'NOT_FOUND', message: '举报记录不存在' })
      }
      throw e
    }
  })

  // 审计日志
  app.get('/audit', async () => {
    return { items: listAudit() }
  })
}
