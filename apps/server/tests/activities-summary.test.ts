import { describe, expect, it } from 'vitest'
import { generateSummary } from '../src/activities/summary'

/** 按空行切分段落，便于做重复检测 */
function paragraphsOf(summary: string): string[] {
  return summary.split('\n\n').map((p) => p.trim()).filter(Boolean)
}

function countChars(text: string): number {
  return text.replace(/\s/g, '').length
}

describe('template summary generator', () => {
  it('defaults to about 800 characters without repeating any paragraph (DEF-05 / D4)', () => {
    const { summary, source } = generateSummary({
      title: '测试',
      points: ['完成了任务']
    })
    const paragraphs = paragraphsOf(summary)

    expect(source).toBe('template')
    expect(countChars(summary)).toBeGreaterThanOrEqual(760)
    // 每个段落只能出现一次，不允许用同一句话反复凑字数
    expect(new Set(paragraphs).size).toBe(paragraphs.length)
    for (const paragraph of paragraphs) {
      expect(summary.split(paragraph).length - 1).toBe(1)
    }
  })

  it('fills a 500-character target with distinct sentences (DEF-05 / C4)', () => {
    const { summary } = generateSummary({
      title: '志愿服务',
      meta: '2026年12月5日',
      points: ['完成了场地布置', '协助维持了现场秩序', '参与了活动后的复盘'],
      style: '正式',
      target: 500
    })
    const paragraphs = paragraphsOf(summary)

    expect(countChars(summary)).toBeGreaterThanOrEqual(475)
    expect(new Set(paragraphs).size).toBe(paragraphs.length)
    // 旧实现会把同一句填充句重复 9 次，这里断言最多只出现一次
    expect(summary.split('通过亲身参与').length - 1).toBeLessThanOrEqual(1)
  })

  it('keeps the style-specific ending as the final paragraph', () => {
    const plain = generateSummary({ title: '测试', points: ['完成了任务'], style: '朴实', target: 300 })
    const vivid = generateSummary({ title: '测试', points: ['完成了任务'], style: '生动', target: 300 })

    expect(plain.summary.endsWith('感觉很值得。')).toBe(true)
    expect(vivid.summary.endsWith('闪闪发光的记忆。')).toBe(true)
    expect(countChars(plain.summary)).toBeGreaterThanOrEqual(285)
  })

  it('stops expanding instead of duplicating when the target is unreachable', () => {
    const { summary } = generateSummary({ title: '测试', points: ['完成了任务'], target: 2000 })
    const paragraphs = paragraphsOf(summary)

    expect(new Set(paragraphs).size).toBe(paragraphs.length)
    // 开头 1 段 + 要点 1 段 + 体会句库 24 段 + 结尾 1 段，且不会无限增长
    expect(paragraphs.length).toBeLessThanOrEqual(27)
  })
})
