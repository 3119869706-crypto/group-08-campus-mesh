import type { SummaryRequest, SummaryResponse } from '@campusmesh/shared'

const ENDINGS: Record<string, string> = {
  正式: '本次活动组织有序、流程规范，使我在实践能力与责任意识方面均得到切实提升，达到了预期的育人目标。',
  朴实: '这次活动虽然有点累，但我学到了很多，也认识了不少新朋友，感觉很值得。',
  生动: '回想起活动当天的一幕幕，忙碌而温暖，这份经历会成为我大学生活里闪闪发光的记忆。'
}

const FILLER =
  '通过亲身参与，我对活动的意义有了更真切的体会，也更加明白理论与实践相结合的重要性。'

export function generateSummary(input: SummaryRequest): SummaryResponse {
  const title = input.title.trim()
  const meta = (input.meta ?? '').trim()
  const points = input.points.map((p) => p.trim()).filter(Boolean)
  const style = input.style ?? '正式'
  const target = input.target ?? 800

  const intro = meta ? `${meta}，我参加了「${title}」。` : `我参加了「${title}」。`
  const body = points.map((p) => `在活动过程中，我${p}。`)
  let summary = [intro, ...body, ENDINGS[style] ?? ENDINGS.正式].join('\n\n')

  let guard = 0
  while (summary.replace(/\s/g, '').length < target * 0.95 && guard < 40) {
    summary += `\n\n${FILLER}`
    guard += 1
  }

  return {
    summary,
    source: 'template',
    generatedAt: new Date().toISOString()
  }
}
