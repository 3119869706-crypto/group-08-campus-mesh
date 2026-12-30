import { describe, expect, it } from 'vitest'
import {
  ACTIVITY_CATEGORIES,
  classifyActivity,
  countActivityCategories
} from '../src/lib/activity-category'

describe('classifyActivity', () => {
  it('uses the original site categories when present', () => {
    expect(classifyActivity({ title: '某活动', categories: ['二课活动'] })).toBe('二课活动')
    expect(classifyActivity({ title: '某活动', categories: ['通知公告'] })).toBe('通知公告')
  })

  it('classifies common RSS and real-API wording', () => {
    expect(classifyActivity({ title: '10月无偿献血进校活动', categories: ['社会实践'] })).toBe('志愿实习')
    expect(classifyActivity({ title: '程序设计竞赛报名', categories: [] })).toBe('竞赛相关')
    expect(classifyActivity({ title: '关于课程调整的通知', categories: [] })).toBe('通知公告')
    expect(classifyActivity({ title: '2026年文学院12月寝室安全文明宣传活动', categories: ['志愿公益类'] })).toBe('志愿实习')
    expect(classifyActivity({ title: '学术前沿讲座', categories: ['思想成长类'] })).toBe('二课活动')
  })

  it('returns a category for every known item and counts all buckets', () => {
    const items = [
      { category: classifyActivity({ title: '无偿献血活动' }) },
      { category: classifyActivity({ title: '程序设计竞赛' }) },
      { category: classifyActivity({ title: '课程调整通知' }) }
    ]
    expect(items.every((item) => item.category !== undefined)).toBe(true)
    const counts = countActivityCategories(items)
    expect(counts['全部']).toBe(3)
    expect(Object.keys(counts).sort()).toEqual(['全部', ...ACTIVITY_CATEGORIES].sort())
  })
})
