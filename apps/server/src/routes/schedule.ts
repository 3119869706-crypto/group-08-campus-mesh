import type { FastifyPluginAsync } from 'fastify'
import type {
  ActivityItem,
  ScheduleRecommendationRequest,
  ScheduleRecommendationResponse,
  ScheduleWeeklyPlanRequest,
  ScheduleWeeklyPlanResponse
} from '@campusmesh/shared'
import { loadAiConfig } from '../config/env'
import { LlmClient } from '../ai/llm-client'
import { fetchActivities } from '../activities/rss'
import { extractTimetableCourses } from '../schedule/ocr'
import {
  buildFallbackWeeklyPlan,
  parseAiRecommendations,
  rankRecommendations
} from '../schedule/planner'

const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_CANDIDATES = 120

function cleanText(value: unknown, max = 160): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

function compactCandidate(item: ActivityItem) {
  return {
    activityId: item.id,
    title: cleanText(item.title, 80),
    startTime: item.startTime ?? '',
    location: cleanText(item.location, 40),
    categories: item.categories.slice(0, 4),
    description: cleanText(item.description, 140)
  }
}

function buildRecommendationPrompt(request: ScheduleRecommendationRequest, rules: ActivityItem[]): string {
  const payload = {
    interests: request.interests ?? [],
    busy: request.busy ?? [],
    candidates: rules.map(compactCandidate)
  }
  return [
    '你是校园日程助手。请从候选二课活动中选出最值得用户加入日程的活动（最多 5 个），避免与用户忙碌时间冲突。',
    '只能从候选里选，不要编造活动。每个推荐给出不超过 40 字的中文理由。',
    '只输出 JSON 数组，格式为：[{"activityId":"候选中的 activityId","reason":"理由"}]，不要输出 Markdown 代码块或解释。',
    JSON.stringify(payload)
  ].join('\n')
}

export const scheduleRoutes: FastifyPluginAsync = async (app) => {
  app.post<{ Body: { image?: string; mimeType?: string } | null }>('/schedule/ocr', async (request, reply) => {
    const body = request.body
    const image = body?.image
    if (!image || typeof image !== 'string') {
      return reply.code(400).send({ code: 'IMAGE_REQUIRED', message: '请上传课表截图' })
    }
    const base64 = image.startsWith('data:') ? image.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '') : image
    if (base64.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3)) {
      return reply.code(413).send({ code: 'IMAGE_TOO_LARGE', message: '图片不能超过 8MB' })
    }
    let buffer: Buffer
    try {
      buffer = Buffer.from(base64, 'base64')
      if (buffer.length < 100) throw new Error('empty')
    } catch {
      return reply.code(400).send({ code: 'INVALID_IMAGE', message: '图片数据无效' })
    }
    try {
      const result = await extractTimetableCourses(buffer)
      return result
    } catch {
      return reply.code(422).send({
        code: 'OCR_FAILED',
        message: '课表图片识别失败，请更换清晰的截图，或手动添加课程'
      })
    }
  })

  app.post<{ Body: Partial<ScheduleRecommendationRequest> | null }>(
    '/schedule/recommendations',
    async (request, reply) => {
      const body = request.body ?? {}
      const candidatesInput = Array.isArray(body.candidates) ? body.candidates.slice(0, MAX_CANDIDATES) : undefined
      let candidates = candidatesInput
      if (!candidates) {
        try {
          candidates = (await fetchActivities()).items.slice(0, MAX_CANDIDATES)
        } catch {
          return reply.code(503).send({
            code: 'ACTIVITIES_UNAVAILABLE',
            message: '二课活动暂不可用，无法生成推荐'
          })
        }
      }
      const normalized: ScheduleRecommendationRequest = {
        interests: Array.isArray(body.interests) ? body.interests.filter((x): x is string => typeof x === 'string').slice(0, 12) : [],
        busy: Array.isArray(body.busy) ? body.busy.slice(0, 100) : [],
        candidates,
        excludeIds: Array.isArray(body.excludeIds) ? body.excludeIds.filter((x): x is string => typeof x === 'string') : [],
        limit: typeof body.limit === 'number' ? body.limit : 5
      }
      const rules = rankRecommendations(normalized)
      const ai = loadAiConfig()
      if (!ai.enabled || !rules.length) {
        return { recommendations: rules, source: 'rules', generatedAt: new Date().toISOString() }
      }
      // 只把规则筛出的前 12 条交给模型，避免把整份活动列表发送出去。
      const shortlist = rules.slice(0, 12).map((item) => item.activity)
      const client = new LlmClient(ai)
      try {
        const raw = await client.chat(
          [
            { role: 'system', content: '你只返回 JSON，不返回其他内容。' },
            { role: 'user', content: buildRecommendationPrompt(normalized, shortlist) }
          ],
          { temperature: 0.3 }
        )
        const parsed = parseAiRecommendations(raw, shortlist, normalized.limit ?? 5)
        if (parsed) {
          return {
            recommendations: parsed,
            source: 'ai',
            generatedAt: new Date().toISOString()
          } satisfies ScheduleRecommendationResponse
        }
      } catch {
        // AI 不可用时保持规则推荐，不影响功能。
      }
      return { recommendations: rules, source: 'rules', generatedAt: new Date().toISOString() }
    }
  )

  app.post<{ Body: Partial<ScheduleWeeklyPlanRequest> | null }>(
    '/schedule/weekly-plan',
    async (request) => {
      const body = request.body ?? {}
      const payload: ScheduleWeeklyPlanRequest = {
        weekLabel: cleanText(body.weekLabel, 40) || '本周',
        courses: Array.isArray(body.courses) ? body.courses.slice(0, 80) : [],
        activities: Array.isArray(body.activities) ? body.activities.slice(0, 80) : [],
        interests: Array.isArray(body.interests) ? body.interests.filter((x): x is string => typeof x === 'string') : []
      }
      const fallback = buildFallbackWeeklyPlan(payload)
      const ai = loadAiConfig()
      if (!ai.enabled) {
        return { plan: fallback, source: 'rules', generatedAt: new Date().toISOString() } satisfies ScheduleWeeklyPlanResponse
      }
      try {
        const client = new LlmClient(ai)
        const plan = await client.chat(
          [
            {
              role: 'system',
              content:
                '你是校园日程助手。根据用户提供的课程、活动和兴趣，用中文生成简洁的周计划建议。只能基于提供的数据，不要编造课程或活动；分成 3-5 条，总字数控制在 300 字内。'
            },
            {
              role: 'user',
              content: JSON.stringify({
                weekLabel: payload.weekLabel,
                courses: payload.courses,
                activities: payload.activities,
                interests: payload.interests
              })
            }
          ],
          { temperature: 0.4 }
        )
        const planText = plan.trim()
        if (planText) {
          return { plan: planText, source: 'ai', generatedAt: new Date().toISOString() } satisfies ScheduleWeeklyPlanResponse
        }
      } catch {
        // 回退到本地规则计划。
      }
      return { plan: fallback, source: 'rules', generatedAt: new Date().toISOString() } satisfies ScheduleWeeklyPlanResponse
    }
  )
}
