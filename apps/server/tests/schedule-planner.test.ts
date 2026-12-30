import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ActivityItem, ScheduleWeeklyPlanRequest } from '@campusmesh/shared'
import { buildApp } from '../src/app'
import {
  buildFallbackWeeklyPlan,
  parseAiRecommendations,
  rankRecommendations
} from '../src/schedule/planner'

const now = Date.parse('2026-12-31T00:00:00+08:00')

function activity(overrides: Partial<ActivityItem> & { id: string; title: string; startTime: string }): ActivityItem {
  return {
    id: overrides.id,
    title: overrides.title,
    description: overrides.description ?? '活动说明',
    startTime: overrides.startTime,
    endTime: overrides.endTime,
    location: overrides.location ?? '校内',
    sourceUrl: overrides.sourceUrl ?? `https://example.test/${overrides.id}`,
    categories: overrides.categories ?? ['二课活动'],
    attachments: [],
    publishedAt: overrides.publishedAt ?? '2026-12-01T00:00:00+08:00',
    fetchedAt: overrides.fetchedAt ?? '2026-12-01T00:00:00+08:00',
    contentHash: overrides.contentHash ?? overrides.id
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('schedule recommendations', () => {
  const candidates = [
    activity({
      id: 'volunteer',
      title: '社区志愿服务',
      startTime: '2027-01-05T09:00:00+08:00',
      endTime: '2027-01-05T09:30:00+08:00',
      categories: ['志愿公益类']
    }),
    activity({
      id: 'sport',
      title: '校园定向越野',
      startTime: '2027-01-05T14:00:00+08:00',
      categories: ['文体活动类']
    }),
    activity({
      id: 'conflict',
      title: '冲突的志愿活动',
      startTime: '2027-01-05T09:30:00+08:00',
      endTime: '2027-01-05T10:30:00+08:00',
      categories: ['志愿公益类']
    })
  ]

  it('filters busy and past activities and ranks interest matches first', () => {
    const result = rankRecommendations(
      {
        candidates,
        interests: ['志愿公益'],
        busy: [{ start: '2027-01-05T09:30:00+08:00', end: '2027-01-05T10:30:00+08:00' }]
      },
      now
    )
    expect(result.map((item) => item.activity.id)).not.toContain('conflict')
    expect(result.map((item) => item.activity.id)).toEqual(['volunteer', 'sport'])
    expect(result[0].reason).toContain('志愿公益')
  })

  it('excludes existing and past activities', () => {
    const result = rankRecommendations(
      {
        candidates: [
          ...candidates,
          activity({ id: 'past', title: '已结束活动', startTime: '2026-12-01T09:00:00+08:00' })
        ],
        interests: ['志愿公益'],
        excludeIds: ['volunteer']
      },
      now
    )
    expect(result.map((item) => item.activity.id)).not.toContain('past')
    expect(result.map((item) => item.activity.id)).not.toContain('volunteer')
  })

  it('parses AI JSON and ignores unknown ids', () => {
    const parsed = parseAiRecommendations(
      '```json\n[{"activityId":"sport","reason":"体育类兴趣匹配"},{"activityId":"unknown","reason":"x"}]\n```',
      candidates,
      5
    )
    expect(parsed).toHaveLength(1)
    expect(parsed?.[0].activity.id).toBe('sport')
    expect(parsed?.[0].reason).toBe('体育类兴趣匹配')
  })
})

describe('fallback weekly plan', () => {
  it('contains courses and activities without inventing data', () => {
    const request: ScheduleWeeklyPlanRequest = {
      weekLabel: '第18周',
      courses: [
        {
          id: 'c1',
          title: '高等数学',
          teacher: '白湘阳',
          location: 'W7204',
          weekday: 1,
          startPeriod: 1,
          endPeriod: 2,
          weeks: '1-18',
          reminderMinutes: 15,
          createdAt: '2026-12-01T00:00:00.000Z'
        }
      ],
      activities: [
        {
          id: 'a1',
          activityId: 'volunteer',
          title: '社区志愿服务',
          startTime: '2027-01-05T09:00:00+08:00',
          endTime: '2027-01-05T11:00:00+08:00',
          categories: ['志愿服务'],
          sourceUrl: '',
          reminderMinutes: 60,
          addedAt: '2026-12-01T00:00:00.000Z'
        }
      ],
      interests: ['志愿服务']
    }
    const plan = buildFallbackWeeklyPlan(request)
    expect(plan).toContain('高等数学')
    expect(plan).toContain('社区志愿服务')
    expect(plan).toContain('第18周')
  })
})

describe('schedule routes', () => {
  it('rejects OCR without an image', async () => {
    const app = buildApp()
    const response = await app.inject({ method: 'POST', url: '/api/v1/schedule/ocr', payload: {} })
    expect(response.statusCode).toBe(400)
    await app.close()
  })

  it('returns rule recommendations from provided candidates when AI is not configured', async () => {
    vi.stubEnv('LLM_API_KEY', '')
    const app = buildApp()
    const routeCandidates = [
      activity({
        id: 'volunteer',
        title: '社区志愿服务',
        startTime: '2027-01-05T09:00:00+08:00',
        endTime: '2027-01-05T09:30:00+08:00',
        categories: ['志愿公益类']
      }),
      activity({
        id: 'conflict',
        title: '冲突的志愿活动',
        startTime: '2027-01-05T09:30:00+08:00',
        endTime: '2027-01-05T10:30:00+08:00',
        categories: ['志愿公益类']
      })
    ]
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/schedule/recommendations',
      payload: {
        candidates: routeCandidates,
        interests: ['志愿公益'],
        busy: [{ start: '2027-01-05T09:30:00+08:00', end: '2027-01-05T10:30:00+08:00' }]
      }
    })
    expect(response.statusCode).toBe(200)
    const body = response.json() as { source: string; recommendations: Array<{ activity: { id: string } }> }
    expect(body.source).toBe('rules')
    expect(body.recommendations.map((item) => item.activity.id)).not.toContain('conflict')
    await app.close()
  })

  it('returns a fallback weekly plan when AI is not configured', async () => {
    vi.stubEnv('LLM_API_KEY', '')
    const app = buildApp()
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/schedule/weekly-plan',
      payload: { weekLabel: '第18周', courses: [], activities: [], interests: [] }
    })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ source: 'rules' })
    await app.close()
  })
})
