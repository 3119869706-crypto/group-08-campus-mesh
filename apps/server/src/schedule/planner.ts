import type {
  ActivityItem,
  ScheduleRecommendation,
  ScheduleRecommendationRequest,
  ScheduleWeeklyPlanRequest
} from '@campusmesh/shared'

interface CandidateContext {
  activity: ActivityItem
  start?: number
  end?: number
  score: number
  matchedInterest?: string
}

const INTEREST_KEYWORDS: Record<string, string[]> = {
  志愿公益: ['志愿', '公益', '献血', '义工', '服务'],
  学术科技: ['学术', '讲座', '科技', '人工智能', 'AI', '创新', '竞赛', '挑战杯'],
  文体活动: ['文体', '体育', '运动', '艺术', '文艺', '歌唱', '比赛', '篮球', '足球'],
  社会实践: ['社会实践', '实践', '调研', '走访', '实习', '志愿服务'],
  思想成长: ['思想', '成长', '红色', '党课', '团课', '理论'],
  技能特长: ['技能', '特长', '培训', '工作坊', '实验', '技术']
}

function startOf(activity: ActivityItem): number | undefined {
  if (!activity.startTime) return undefined
  const value = Date.parse(activity.startTime)
  return Number.isNaN(value) ? undefined : value
}

function endOf(activity: ActivityItem, start: number | undefined): number | undefined {
  const end = activity.endTime ? Date.parse(activity.endTime) : NaN
  if (!Number.isNaN(end)) return end
  return start === undefined ? undefined : start + 2 * 60 * 60 * 1000
}

function overlaps(start: number | undefined, end: number | undefined, busy: ScheduleRecommendationRequest['busy']): boolean {
  if (start === undefined) return false
  const finish = end ?? start + 60 * 60 * 1000
  return (busy ?? []).some((slot) => {
    const bStart = Date.parse(slot.start)
    const bEnd = Date.parse(slot.end)
    if (Number.isNaN(bStart) || Number.isNaN(bEnd)) return false
    return start < bEnd && finish > bStart
  })
}

function matchedInterest(activity: ActivityItem, interests: string[]): string | undefined {
  if (!interests.length) return undefined
  const haystack = [activity.title, activity.description, ...activity.categories].join(' ').toLowerCase()
  for (const interest of interests) {
    const words = INTEREST_KEYWORDS[interest] ?? [interest]
    if (haystack.includes(interest.toLowerCase()) || words.some((word) => haystack.includes(word.toLowerCase()))) {
      return interest
    }
  }
}

/**
 * 规则推荐：先排除时间冲突/已经加入/已结束的活动，再按兴趣和开始时间排序。
 * AI 不可用时依然有明确、可解释的推荐结果。
 */
export function rankRecommendations(
  request: ScheduleRecommendationRequest,
  now: number = Date.now()
): ScheduleRecommendation[] {
  const candidates = request.candidates ?? []
  const exclude = new Set(request.excludeIds ?? [])
  const interests = (request.interests ?? []).filter(Boolean)
  const limit = Math.max(1, Math.min(request.limit ?? 5, 10))
  const contexts: CandidateContext[] = []

  for (const activity of candidates) {
    if (exclude.has(activity.id)) continue
    const start = startOf(activity)
    const end = endOf(activity, start)
    // 推荐结果必须能一键加入日程：没有开始时间的征稿/公告类条目先不推荐。
    if (start === undefined || start < now - 30 * 60 * 1000) continue
    if (overlaps(start, end, request.busy)) continue
    const interest = matchedInterest(activity, interests)
    let score = interest ? 40 : 0
    if (activity.categories.some((category) => interests.some((item) => category.includes(item) || item.includes(category)))) {
      score += 20
    }
    if (start !== undefined && start - now < 48 * 60 * 60 * 1000) score += 8
    if (start !== undefined && start - now < 7 * 24 * 60 * 60 * 1000) score += 4
    contexts.push({ activity, start, end, score, matchedInterest: interest })
  }

  contexts.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (a.start === undefined && b.start === undefined) return a.activity.id.localeCompare(b.activity.id)
    if (a.start === undefined) return 1
    if (b.start === undefined) return -1
    return a.start - b.start
  })

  return contexts.slice(0, limit).map(({ activity, matchedInterest: interest }) => ({
    activity,
    score: Math.round((interest ? 1 : 0) * 100 + activity.categories.length),
    reason: interest
      ? `与你关注的「${interest}」方向匹配，且与当前日程不冲突`
      : '与当前课程/活动时间不冲突，可按空档参加'
  }))
}

async function requireActivityCandidates(
  request: ScheduleRecommendationRequest
): Promise<ActivityItem[]> {
  if (Array.isArray(request.candidates)) return request.candidates
  const { fetchActivities } = await import('../activities/rss')
  const result = await fetchActivities()
  return result.items
}

export async function recommendActivities(
  request: ScheduleRecommendationRequest,
  now: number = Date.now()
): Promise<{ recommendations: ScheduleRecommendation[]; source: 'rules' | 'ai' }> {
  return { recommendations: rankRecommendations({ ...request, candidates: await requireActivityCandidates(request) }, now), source: 'rules' }
}

export function buildFallbackWeeklyPlan(request: ScheduleWeeklyPlanRequest): string {
  const lines: string[] = [`${request.weekLabel} 日程建议：`]
  const courses = [...request.courses].sort((a, b) => a.weekday - b.weekday || a.startPeriod - b.startPeriod)
  const activities = [...request.activities].sort((a, b) => a.startTime.localeCompare(b.startTime))
  if (courses.length) {
    lines.push('', '课程：')
    for (const course of courses) {
      lines.push(`- 周${course.weekday} 第${course.startPeriod}-${course.endPeriod}节 ${course.title}${course.location ? `（${course.location}）` : ''}`)
    }
  }
  if (activities.length) {
    lines.push('', '已加入的活动：')
    for (const activity of activities) {
      lines.push(`- ${activity.title}${activity.location ? `（${activity.location}）` : ''}`)
    }
  }
  if (request.interests?.length) {
    lines.push('', `兴趣方向：${request.interests.join('、')}。`)
  }
  lines.push('', '建议：优先打卡时间较早的活动；空档优先安排自习和课程复习；如出现时间重叠，先在日程中调整。')
  return lines.join('\n')
}

export function parseAiRecommendations(
  raw: string,
  candidates: ActivityItem[],
  limit = 5
): ScheduleRecommendation[] | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/, '')
    .trim()
  try {
    const parsed = JSON.parse(cleaned) as Array<{ activityId?: string; reason?: string }> | { recommendations?: Array<{ activityId?: string; reason?: string }> }
    const rows = Array.isArray(parsed) ? parsed : parsed.recommendations
    if (!Array.isArray(rows)) return null
    const byId = new Map(candidates.map((item) => [item.id, item]))
    const seen = new Set<string>()
    const result: ScheduleRecommendation[] = []
    for (const row of rows) {
      if (!row || typeof row.activityId !== 'string' || !byId.has(row.activityId) || seen.has(row.activityId)) continue
      seen.add(row.activityId)
      result.push({
        activity: byId.get(row.activityId)!,
        score: 100,
        reason: typeof row.reason === 'string' && row.reason.trim() ? row.reason.trim().slice(0, 240) : 'AI 根据你的日程与兴趣推荐'
      })
      if (result.length >= limit) break
    }
    return result.length ? result : null
  } catch {
    return null
  }
}
