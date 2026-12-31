import { ref } from 'vue'

/** localStorage 中收藏记录的默认键名 */
export const BOOKMARKED_STORAGE_KEY = 'campusmesh_bookmarked_posts'

/** 最小存储接口，便于在测试中用内存对象替代 localStorage */
export interface BookmarkStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** 从存储读取已收藏帖子 id；数据缺失、格式非法或解析失败时返回空数组，不抛错 */
export function loadBookmarkedIds(
  storage: BookmarkStorage,
  key: string = BOOKMARKED_STORAGE_KEY
): number[] {
  const raw = storage.getItem(key)
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((x): x is number => Number.isInteger(x) && x > 0)
  } catch {
    return []
  }
}

/** 把已收藏 id 写入存储 */
export function saveBookmarkedIds(
  ids: number[],
  storage: BookmarkStorage,
  key: string = BOOKMARKED_STORAGE_KEY
): void {
  storage.setItem(key, JSON.stringify(ids))
}

/** 切换某个帖子的收藏标记，返回新数组且不修改原数组、自动去重 */
export function toggleBookmarkedId(ids: number[], id: number): number[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
}

/** 判断帖子是否已收藏 */
export function isBookmarkedId(ids: number[], id: number): boolean {
  return ids.includes(id)
}

/**
 * 响应式收藏状态：用 ref 持有 id 数组，每次切换自动持久化。
 * 注入 storage 便于测试，默认使用浏览器 localStorage。
 */
export function useBookmarkedPosts(
  storage: BookmarkStorage = localStorage,
  key: string = BOOKMARKED_STORAGE_KEY
) {
  const bookmarkedIds = ref<number[]>(loadBookmarkedIds(storage, key))

  function isBookmarked(id: number): boolean {
    return bookmarkedIds.value.includes(id)
  }

  function toggle(id: number): void {
    bookmarkedIds.value = toggleBookmarkedId(bookmarkedIds.value, id)
    saveBookmarkedIds(bookmarkedIds.value, storage, key)
  }

  return { bookmarkedIds, isBookmarked, toggle }
}
