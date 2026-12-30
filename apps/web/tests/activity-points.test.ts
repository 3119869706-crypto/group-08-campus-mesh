import { describe, expect, it } from 'vitest'
import { deriveActivityPoints } from '../src/lib/activity-points'

describe('deriveActivityPoints', () => {
  it('splits a longer description into three points', () => {
    const points = deriveActivityPoints({
      title: '社区志愿服务',
      description: '负责入口签到与物资发放。服务 3 小时，累计引导 120 人次。体会到组织与沟通的重要性。',
      categories: ['志愿服务']
    })
    expect(points).toHaveLength(3)
    expect(points[0]).toContain('签到与物资发放')
    expect(points[2]).toContain('组织与沟通')
  })

  it('fills points from title, location and category for short real-API descriptions', () => {
    const points = deriveActivityPoints({
      title: '2026年文学院12月寝室安全文明宣传活动',
      description: '文学院2026年12月查寝',
      location: '文学院全体学生寝室',
      categories: ['志愿公益类']
    })
    expect(points).toHaveLength(3)
    expect(points.every((p) => p.length > 0)).toBe(true)
    expect(points.join(' ')).toContain('文学院全体学生寝室')
    expect(points.join(' ')).toContain('文学院2026年12月查寝')
  })

  it('does not produce duplicate points when description is reused', () => {
    const points = deriveActivityPoints({
      title: '活动',
      description: '同一句话重复。同一句话重复。',
      categories: ['二课活动']
    })
    expect(points).toHaveLength(3)
    expect(new Set(points).size).toBe(3)
  })
})
