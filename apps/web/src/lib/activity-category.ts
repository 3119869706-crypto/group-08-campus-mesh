export const ACTIVITY_CATEGORIES = [
  '通知公告',
  '竞赛相关',
  '志愿实习',
  '二课活动',
  '问卷填表',
  '其它分类'
] as const

export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number]
export const ACTIVITY_CATEGORY_FILTERS = ['全部', ...ACTIVITY_CATEGORIES] as const

export interface ActivityCategorySource {
  title: string
  description?: string
  categories?: string[]
}

/**
 * 把 RSS 的原始分类/标签归一化为与原站一致的 7 个分类。
 * 原站分类：通知公告 / 竞赛相关 / 志愿实习 / 二课活动 / 问卷填表 / 其它分类。
 */
export function classifyActivity(item: ActivityCategorySource): ActivityCategory {
  const tags = (item.categories ?? []).join(' ')
  const haystack = [item.title, item.description ?? '', tags].join(' ')

  // 原始标签已经给出宽分类时，优先沿用。
  const raw = (item.categories ?? []).find((category) =>
    (ACTIVITY_CATEGORIES as readonly string[]).includes(category)
  )
  if (raw) return raw as ActivityCategory

  if (/问卷|调查|填表/.test(haystack)) return '问卷填表'
  if (/志愿|公益|献血|义工/.test(haystack)) return '志愿实习'
  if (/竞赛|比赛|大赛|挑战赛|锦标赛|选拔赛/.test(haystack)) return '竞赛相关'
  if (/二课|第二课堂|赣青|学分|绩点|学时/.test(haystack)) return '二课活动'
  if (/通知|公告|公示|招募/.test(haystack)) return '通知公告'
  if (/思想成长|文体活动|技能特长|社会实践|创新创业|政治理论/.test(tags)) return '二课活动'
  return '其它分类'
}

export function countActivityCategories(
  items: Array<{ category: ActivityCategory }>
): Record<string, number> {
  const counts: Record<string, number> = { 全部: items.length }
  for (const category of ACTIVITY_CATEGORIES) counts[category] = 0
  for (const item of items) counts[item.category] = (counts[item.category] ?? 0) + 1
  return counts
}
