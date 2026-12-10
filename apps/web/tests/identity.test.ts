import { describe, expect, it, vi } from 'vitest'
import type { AnonymousIdentity } from '@campusmesh/shared'
import {
  clearIdentity,
  ensureIdentity,
  loadIdentity,
  resetIdentity,
  saveIdentity
} from '../src/identity'

const STORAGE_KEY = 'campusmesh.identity.v1'

function memoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    removeItem: (key: string) => {
      data.delete(key)
    },
    setItem: (key: string, value: string) => {
      data.set(key, value)
    }
  } as Storage
}

const first: AnonymousIdentity = {
  anonId: 'u_aaaaaa',
  nickname: '匿名同学#AAAA',
  token: 'token-a',
  expiresIn: 86400
}

describe('anonymous identity storage', () => {
  it('returns null when nothing is stored', () => {
    expect(loadIdentity(memoryStorage())).toBeNull()
  })

  it('saves and loads an identity', () => {
    const store = memoryStorage()
    expect(saveIdentity(first, store)).toBe(true)
    expect(loadIdentity(store)).toEqual(first)
  })

  it('ignores malformed or incomplete data', () => {
    const store = memoryStorage()
    store.setItem(STORAGE_KEY, '{bad json')
    expect(loadIdentity(store)).toBeNull()
    store.setItem(STORAGE_KEY, JSON.stringify({ anonId: 'u_x' }))
    expect(loadIdentity(store)).toBeNull()
  })

  it('drops and clears an expired identity', () => {
    const store = memoryStorage()
    saveIdentity(first, store)
    const stored = JSON.parse(store.getItem(STORAGE_KEY) as string)
    store.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...stored, createdAt: Date.now() - (first.expiresIn + 1) * 1000 })
    )
    expect(loadIdentity(store)).toBeNull()
    expect(store.getItem(STORAGE_KEY)).toBeNull()
  })

  it('reuses the stored identity instead of creating a new one', async () => {
    const store = memoryStorage()
    saveIdentity(first, store)
    let calls = 0
    const created = await ensureIdentity(async () => {
      calls += 1
      return { ...first, anonId: 'u_bbbbbb' }
    }, store)
    expect(calls).toBe(0)
    expect(created.anonId).toBe('u_aaaaaa')
  })

  it('creates and persists when empty', async () => {
    const store = memoryStorage()
    const created = await ensureIdentity(async () => ({ ...first, anonId: 'u_cccccc' }), store)
    expect(created.anonId).toBe('u_cccccc')
    expect(loadIdentity(store)?.anonId).toBe('u_cccccc')
  })

  it('keeps the old identity when reset creation fails', async () => {
    const store = memoryStorage()
    saveIdentity(first, store)
    await expect(
      resetIdentity(async () => {
        throw new Error('create failed')
      }, store)
    ).rejects.toThrow('create failed')
    expect(loadIdentity(store)?.anonId).toBe('u_aaaaaa')
  })

  it('replaces the old identity on successful reset', async () => {
    const store = memoryStorage()
    saveIdentity(first, store)
    const created = await resetIdentity(async () => ({ ...first, anonId: 'u_dddddd' }), store)
    expect(created.anonId).toBe('u_dddddd')
    expect(loadIdentity(store)?.anonId).toBe('u_dddddd')
  })

  it('does not throw when storage quota is exceeded', () => {
    const store = memoryStorage()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(store, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    expect(saveIdentity(first, store)).toBe(false)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('still returns the in-memory identity when persistence fails', async () => {
    const store = memoryStorage()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(store, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    const created = await ensureIdentity(async () => ({ ...first, anonId: 'u_eeeeee' }), store)
    expect(created.anonId).toBe('u_eeeeee')
    expect(loadIdentity(store)).toBeNull()
    warn.mockRestore()
  })

  it('clearIdentity removes the stored value', () => {
    const store = memoryStorage()
    saveIdentity(first, store)
    clearIdentity(store)
    expect(loadIdentity(store)).toBeNull()
  })
})
