import type { SummaryRequest, SummaryResponse } from '@campusmesh/shared'

const ENDINGS: Record<string, string> = {
  正式: '本次活动组织有序、流程规范，使我在实践能力与责任意识方面均得到切实提升，达到了预期的育人目标。',
  朴实: '这次活动虽然有点累，但我学到了很多，也认识了不少新朋友，感觉很值得。',
  生动: '回想起活动当天的一幕幕，忙碌而温暖，这份经历会成为我大学生活里闪闪发光的记忆。'
}

/**
 * 用于补足篇幅的体会句库。
 * 每句只使用一次，句库用尽即停止补足；宁可略短于目标字数，也不重复同一句话凑数。
 */
const REFLECTIONS: string[] = [
  '通过亲身参与，我对活动的意义有了更真切的体会，也更加明白理论与实践相结合的重要性。',
  '在与同伴分工协作的过程中，我学会了先明确目标再拆解任务，沟通成本明显降低。',
  '活动中遇到的临时状况让我意识到，准备再充分也需要留出调整的余地。',
  '把课堂上学到的知识用到具体任务里，我才真正理解其中的细节与边界。',
  '服务他人的过程也让我重新审视自己的做事方式，耐心和细致比想象中更重要。',
  '这次经历让我更愿意主动承担任务，而不是等着别人来安排。',
  '从计划到执行再到复盘，完整的流程让我对“把一件事做完”有了新的认识。',
  '和不同专业的同学合作，让我看到同一件事可以有很多种解决思路。',
  '活动结束后的总结环节提醒我，及时记录和反思才能让经验真正留下来。',
  '在有限的时间里完成任务，让我学会了区分轻重缓急。',
  '面对不熟悉的工作，我先观察再动手，效率比预想中更高。',
  '这次活动让我体会到，良好的秩序来自每个人对细节的自觉遵守。',
  '与老师和工作人员的交流，让我了解到活动背后还有许多不为人知的准备。',
  '我把这次的经验整理成了自己的做事清单，希望下次活动能够用上。',
  '参与其中让我对校园公共服务有了更多理解，也更愿意在下一次主动报名。',
  '当任务出现偏差时，及时沟通比独自硬扛更能解决问题。',
  '这次经历让我意识到，责任感体现在每一件小事是否做到位。',
  '从他人的反馈里，我看到了自己还需要改进的地方。',
  '把复杂任务拆成小步骤之后，原本棘手的问题变得可以推进。',
  '活动中的分工让我明白，信任队友和及时补位同样重要。',
  '我在这次活动中尝试了以前没做过的工作，积累了新的经验。',
  '回顾整个过程，最宝贵的收获是把想法落成了具体行动。',
  '这次参与让我更清楚自己擅长什么、还需要补足什么。',
  '我希望把这次形成的习惯延续到日常学习和生活中。'
]

/** 统计去除空白后的字符数，与用户感知的字数口径保持一致 */
function countChars(text: string): number {
  return text.replace(/\s/g, '').length
}

export function generateSummary(input: SummaryRequest): SummaryResponse {
  const title = input.title.trim()
  const meta = (input.meta ?? '').trim()
  const points = input.points.map((p) => p.trim()).filter(Boolean)
  const style = input.style ?? '正式'
  const target = input.target ?? 800

  const intro = meta ? `${meta}，我参加了「${title}」。` : `我参加了「${title}」。`
  const body = points.map((p) => `在活动过程中，我${p}。`)
  const ending = ENDINGS[style] ?? ENDINGS.正式

  // 正文段落：开头 + 各要点
  const sections: string[] = [intro, ...body]

  // 用不重复的体会句补足篇幅，插入在结尾之前，保证结尾始终收束全文
  let used = 0
  while (countChars([...sections, ending].join('\n\n')) < target * 0.95 && used < REFLECTIONS.length) {
    sections.push(REFLECTIONS[used])
    used += 1
  }

  const summary = [...sections, ending].join('\n\n')

  return {
    summary,
    source: 'template',
    generatedAt: new Date().toISOString()
  }
}
