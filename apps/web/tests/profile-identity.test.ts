import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AnonymousIdentity } from '@campusmesh/shared'

const mocks = vi.hoisted(() => ({
  createIdentity: vi.fn<(nickname?: string) => Promise<AnonymousIdentity>>()
}))

vi.mock('../src/api', () => ({
  createIdentity: mocks.createIdentity
}))

import { useWallIdentity } from '../src/composables/wall/useWallIdentity'
import {
  ANON_ID_KEY,
  ANON_TOKEN_KEY,
  loadWallIdentity,
  saveWallIdentity
} from '../src/lib/profile/store'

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

let storage: Storage

beforeEach(() => {
  storage = memoryStorage()
  vi.stubGlobal('localStorage', storage)
  mocks.createIdentity.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const created: AnonymousIdentity = {
  anonId: 'u_new123',
  nickname: '匿名同学#NEW',
  token: 'token-new',
  expiresIn: 86400
}

describe('useWallIdentity：同时持久化 anonId 与 token', () => {
  it('reuses an existing identity that has a token without calling createIdentity', async () => {
    saveWallIdentity({ anonId: 'u_aaaaaa', token: 'token-old' })
    const { anonId, token, ensureIdentity } = useWallIdentity()

    const id = await ensureIdentity()

    expect(id).toBe('u_aaaaaa')
    expect(anonId.value).toBe('u_aaaaaa')
    expect(token.value).toBe('token-old')
    expect(mocks.createIdentity).not.toHaveBeenCalled()
  })

  it('treats a legacy anonId without token as missing and persists a new identity with token', async () => {
    storage.setItem(ANON_ID_KEY, 'u_legacy')
    mocks.createIdentity.mockResolvedValue(created)
    const { anonId, token, ensureIdentity } = useWallIdentity()

    const id = await ensureIdentity()

    expect(mocks.createIdentity).toHaveBeenCalledTimes(1)
    expect(id).toBe('u_new123')
    expect(anonId.value).toBe('u_new123')
    expect(token.value).toBe('token-new')
    expect(storage.getItem(ANON_ID_KEY)).toBe('u_new123')
    expect(storage.getItem(ANON_TOKEN_KEY)).toBe('token-new')
    expect(loadWallIdentity()).toEqual({ anonId: 'u_new123', token: 'token-new' })
  })

  it('creates and stores an identity when nothing is stored', async () => {
    mocks.createIdentity.mockResolvedValue(created)
    const { anonId, ensureIdentity } = useWallIdentity()

    await ensureIdentity()
    await ensureIdentity()

    // 第二次已能读到刚保存的身份，不会重复创建
    expect(mocks.createIdentity).toHaveBeenCalledTimes(1)
    expect(anonId.value).toBe('u_new123')
    expect(storage.getItem(ANON_TOKEN_KEY)).toBe('token-new')
  })

  it('clearIdentity removes anonId and token and resets refs', async () => {
    saveWallIdentity({ anonId: 'u_aaaaaa', token: 'token-old' })
    const { anonId, token, ensureIdentity, clearIdentity } = useWallIdentity()
    await ensureIdentity()

    clearIdentity()

    expect(anonId.value).toBe('')
    expect(token.value).toBe('')
    expect(storage.getItem(ANON_ID_KEY)).toBeNull()
    expect(storage.getItem(ANON_TOKEN_KEY)).toBeNull()
  })
})
