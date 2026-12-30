export interface ActivityPointSource {
  title: string
  description?: string
  location?: string
  categories?: string[]
}

/**
 * 从活动描述中提取最多 3 条要点，供“AI 生成总结”接口使用。
 * 真实二课接口只提供短活动说明，这里用标题/地点/分类补齐，
 * 避免把空 points 传给服务端后落入重复模板。
 */
export function deriveActivityPoints(item: ActivityPointSource): string[] {
  const points = [
    ...new Set(
      (item.description ?? '')
        .split(/[。！？；\n]+/)
        .map((part) => part.trim())
        .filter((part) => part.length >= 4)
    )
  ].slice(0, 3)

  if (points.length < 3) {
    points.push(`了解「${item.title}」的活动背景与要求`)
  }
  if (points.length < 3 && item.location) {
    points.push(`在${item.location}参与现场活动`)
  }
  if (points.length < 3) {
    points.push(`结合${item.categories?.[0] ?? '二课活动'}主题完成个人记录`)
  }
  return points.slice(0, 3)
}
