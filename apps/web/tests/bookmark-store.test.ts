import { describe, expect, it } from 'vitest'
import {
  BOOKMARKED_STORAGE_KEY,
  isBookmarkedId,
  loadBookmarkedIds,
  saveBookmarkedIds,
  toggleBookmarkedId,
  useBookmarkedPosts,
  type BookmarkStorage
} from '../src/lib/wall/bookmark-store'

type FakeStorage = BookmarkStorage & { read: () => Record<string, string> }

function fakeStorage(initial: Record<string, string> = {}): FakeStorage {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => void map.set(key, value),
    read: () => Object.fromEntries(map)
  }
}

describe('wall bookmark-store pure functions', () => {
  it('loadBookmarkedIds returns empty for missing, invalid or non-array data', () => {
    expect(loadBookmarkedIds(fakeStorage())).toEqual([])
    expect(loadBookmarkedIds(fakeStorage({ [BOOKMARKED_STORAGE_KEY]: 'not-json' }))).toEqual([])
    expect(loadBookmarkedIds(fakeStorage({ [BOOKMARKED_STORAGE_KEY]: '{"a":1}' }))).toEqual([])
    expect(
      loadBookmarkedIds(fakeStorage({ [BOOKMARKED_STORAGE_KEY]: '[1, "x", 2.5, 3, -4, 0]' }))
    ).toEqual([1, 3])
  })

  it('saveBookmarkedIds round-trips integer ids through loadBookmarkedIds', () => {
    const storage = fakeStorage()
    saveBookmarkedIds([4, 5], storage)
    expect(loadBookmarkedIds(storage)).toEqual([4, 5])
  })

  it('toggleBookmarkedId adds then removes without mutating the original array', () => {
    const initial = [1]
    const added = toggleBookmarkedId(initial, 2)
    expect(added).toEqual([1, 2])
    expect(initial).toEqual([1])
    const removed = toggleBookmarkedId(added, 1)
    expect(removed).toEqual([2])
  })

  it('isBookmarkedId reflects membership', () => {
    expect(isBookmarkedId([1, 2], 2)).toBe(true)
    expect(isBookmarkedId([1, 2], 3)).toBe(false)
  })
})

describe('useBookmarkedPosts composable', () => {
  it('initializes from storage and toggles with persistence', () => {
    const storage = fakeStorage({ [BOOKMARKED_STORAGE_KEY]: '[7]' })
    const store = useBookmarkedPosts(storage)
    expect(store.isBookmarked(7)).toBe(true)
    expect(store.isBookmarked(8)).toBe(false)

    store.toggle(8)
    expect(store.bookmarkedIds.value).toEqual([7, 8])
    expect(storage.read()[BOOKMARKED_STORAGE_KEY]).toBe('[7,8]')

    store.toggle(7)
    expect(store.bookmarkedIds.value).toEqual([8])
    expect(store.isBookmarked(7)).toBe(false)
  })

  it('uses a custom storage key when provided', () => {
    const storage = fakeStorage()
    useBookmarkedPosts(storage, 'custom_key').toggle(1)
    expect(storage.read().custom_key).toBe('[1]')
  })

  it('restores bookmarks saved by a previous store (survives refresh)', () => {
    const storage = fakeStorage()
    useBookmarkedPosts(storage).toggle(12)
    const reloaded = useBookmarkedPosts(storage)
    expect(reloaded.isBookmarked(12)).toBe(true)
    expect(reloaded.bookmarkedIds.value).toEqual([12])
  })
})
