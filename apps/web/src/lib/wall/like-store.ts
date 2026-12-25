import { ref } from 'vue'

/** localStorage 中点赞记录的默认键名 */
export const LIKED_STORAGE_KEY = 'campusmesh_liked_posts'

/** 最小存储接口，便于在测试中用内存对象替代 localStorage */
export interface LikeStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** 从存储读取已点赞帖子 id；数据缺失、格式非法或解析失败时返回空数组，不抛错 */
export function loadLikedIds(storage: LikeStorage, key: string = LIKED_STORAGE_KEY): number[] {
  const raw = storage.getItem(key)
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((x): x is number => Number.isInteger(x))
  } catch {
    return []
  }
}

/** 把已点赞 id 写入存储 */
export function saveLikedIds(ids: number[], storage: LikeStorage, key: string = LIKED_STORAGE_KEY): void {
  storage.setItem(key, JSON.stringify(ids))
}

/** 切换某个帖子的点赞标记，返回新数组且不修改原数组、自动去重 */
export function toggleLikedId(ids: number[], id: number): number[] {
  return ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]
}

/** 判断帖子是否已点赞 */
export function isLikedId(ids: number[], id: number): boolean {
  return ids.includes(id)
}

/**
 * 响应式点赞状态：用 ref 持有 id 数组，每次切换自动持久化。
 * 注入 storage 便于测试，默认使用浏览器 localStorage。
 */
export function useLikedPosts(storage: LikeStorage = localStorage, key: string = LIKED_STORAGE_KEY) {
  const likedIds = ref<number[]>(loadLikedIds(storage, key))

  function isLiked(id: number): boolean {
    return likedIds.value.includes(id)
  }

  function toggle(id: number): void {
    likedIds.value = toggleLikedId(likedIds.value, id)
    saveLikedIds(likedIds.value, storage, key)
  }

  return { likedIds, isLiked, toggle }
}
