import { describe, expect, it } from 'vitest'
import {
  LIKED_STORAGE_KEY,
  isLikedId,
  loadLikedIds,
  saveLikedIds,
  toggleLikedId,
  useLikedPosts,
  type LikeStorage
} from '../src/lib/wall/like-store'

type FakeStorage = LikeStorage & { read: () => Record<string, string> }

function fakeStorage(initial: Record<string, string> = {}): FakeStorage {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => void map.set(key, value),
    read: () => Object.fromEntries(map)
  }
}

describe('wall like-store pure functions', () => {
  it('loadLikedIds returns empty for missing, invalid or non-array data', () => {
    expect(loadLikedIds(fakeStorage())).toEqual([])
    expect(loadLikedIds(fakeStorage({ [LIKED_STORAGE_KEY]: 'not-json' }))).toEqual([])
    expect(loadLikedIds(fakeStorage({ [LIKED_STORAGE_KEY]: '{"a":1}' }))).toEqual([])
    expect(loadLikedIds(fakeStorage({ [LIKED_STORAGE_KEY]: '[1, "x", 2.5, 3]' }))).toEqual([1, 3])
  })

  it('saveLikedIds round-trips integer ids through loadLikedIds', () => {
    const storage = fakeStorage()
    saveLikedIds([4, 5], storage)
    expect(loadLikedIds(storage)).toEqual([4, 5])
  })

  it('toggleLikedId adds then removes without mutating the original array', () => {
    const initial = [1]
    const added = toggleLikedId(initial, 2)
    expect(added).toEqual([1, 2])
    expect(initial).toEqual([1])
    const removed = toggleLikedId(added, 1)
    expect(removed).toEqual([2])
  })

  it('isLikedId reflects membership', () => {
    expect(isLikedId([1, 2], 2)).toBe(true)
    expect(isLikedId([1, 2], 3)).toBe(false)
  })
})

describe('useLikedPosts composable', () => {
  it('initializes from storage and toggles with persistence', () => {
    const storage = fakeStorage({ [LIKED_STORAGE_KEY]: '[7]' })
    const store = useLikedPosts(storage)
    expect(store.isLiked(7)).toBe(true)
    expect(store.isLiked(8)).toBe(false)

    store.toggle(8)
    expect(store.likedIds.value).toEqual([7, 8])
    expect(storage.read()[LIKED_STORAGE_KEY]).toBe('[7,8]')

    store.toggle(7)
    expect(store.likedIds.value).toEqual([8])
    expect(store.isLiked(7)).toBe(false)
  })

  it('uses a custom storage key when provided', () => {
    const storage = fakeStorage()
    useLikedPosts(storage, 'custom_key').toggle(1)
    expect(storage.read().custom_key).toBe('[1]')
  })
})
