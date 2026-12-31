import { describe, expect, it, vi } from 'vitest'
import type { ProfilePublicJwk, PublicProfile } from '@campusmesh/shared'
import {
  ANON_ID_KEY,
  ANON_TOKEN_KEY,
  PROFILE_RECORD_KEY,
  clearProfileRecord,
  clearWallIdentity,
  loadAnonToken,
  loadProfileRecord,
  loadWallIdentity,
  saveProfileRecord,
  saveWallIdentity,
  toLocalProfileRecord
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

const publicKey: ProfilePublicJwk = {
  kty: 'EC',
  crv: 'P-256',
  x: 'A'.repeat(43),
  y: 'B'.repeat(43)
}

const publicProfile: PublicProfile = {
  anonId: 'u_aaaaaa',
  code: 'CM-A1B2-C3D4-E5F6',
  displayName: '林同学',
  school: '计算机信息工程学院',
  major: '软件工程',
  grade: '2024 级',
  bio: '喜欢开源',
  mode: 'public',
  publicKey,
  updatedAt: '2026-12-31T00:00:00.000Z'
}

describe('匿名身份（anonId + token）本地存储', () => {
  it('returns null when nothing is stored', () => {
    expect(loadWallIdentity(memoryStorage())).toBeNull()
    expect(loadAnonToken(memoryStorage())).toBe('')
  })

  it('saves and loads both anonId and token under the existing/new keys', () => {
    const store = memoryStorage()
    expect(saveWallIdentity({ anonId: 'u_aaaaaa', token: 'token-123' }, store)).toBe(true)
    expect(store.getItem(ANON_ID_KEY)).toBe('u_aaaaaa')
    expect(store.getItem(ANON_TOKEN_KEY)).toBe('token-123')
    expect(loadWallIdentity(store)).toEqual({ anonId: 'u_aaaaaa', token: 'token-123' })
    expect(loadAnonToken(store)).toBe('token-123')
  })

  it('treats a legacy anonId without a token as not usable, without erasing it', () => {
    const store = memoryStorage()
    store.setItem(ANON_ID_KEY, 'u_legacy')
    expect(loadWallIdentity(store)).toBeNull()
    expect(loadAnonToken(store)).toBe('')
    // 读取本身不删除旧值；useWallIdentity 会在申请到新身份后覆盖
    expect(store.getItem(ANON_ID_KEY)).toBe('u_legacy')
  })

  it('clearWallIdentity removes both keys', () => {
    const store = memoryStorage()
    saveWallIdentity({ anonId: 'u_aaaaaa', token: 'token-123' }, store)
    clearWallIdentity(store)
    expect(store.getItem(ANON_ID_KEY)).toBeNull()
    expect(store.getItem(ANON_TOKEN_KEY)).toBeNull()
    expect(loadWallIdentity(store)).toBeNull()
  })

  it('returns false and warns when storage quota is exceeded', () => {
    const store = memoryStorage()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(store, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    expect(saveWallIdentity({ anonId: 'u_aaaaaa', token: 'token-123' }, store)).toBe(false)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('个人资料本机记录（公开 JWK + 资料 + 签名）', () => {
  it('saves and loads a public-mode profile record round-trip', () => {
    const store = memoryStorage()
    const record = toLocalProfileRecord(publicProfile, 'signature-abc')
    expect(record.signature).toBe('signature-abc')
    expect(record.mode).toBe('public')
    expect(saveProfileRecord(record, store)).toBe(true)
    expect(loadProfileRecord(store)).toEqual(record)
    expect(store.getItem(PROFILE_RECORD_KEY)).toContain('"kty":"EC"')
  })

  it('round-trips an anonymous-mode fresh record without a signature', () => {
    const store = memoryStorage()
    saveProfileRecord(
      {
        anonId: 'u_bbbbbb',
        publicKey,
        code: 'CM-0000-1111-2222',
        displayName: '',
        school: '',
        major: '',
        grade: '',
        bio: '',
        mode: 'anonymous'
      },
      store
    )
    expect(loadProfileRecord(store)).toMatchObject({
      anonId: 'u_bbbbbb',
      code: 'CM-0000-1111-2222',
      mode: 'anonymous',
      publicKey
    })
    expect(loadProfileRecord(store)?.signature).toBeUndefined()
  })

  it('ignores malformed or incomplete records', () => {
    const store = memoryStorage()
    expect(loadProfileRecord(store)).toBeNull()

    store.setItem(PROFILE_RECORD_KEY, '{bad json')
    expect(loadProfileRecord(store)).toBeNull()

    store.setItem(
      PROFILE_RECORD_KEY,
      JSON.stringify({ ...toLocalProfileRecord(publicProfile, 'sig'), code: 'not-a-code' })
    )
    expect(loadProfileRecord(store)).toBeNull()

    store.setItem(
      PROFILE_RECORD_KEY,
      JSON.stringify({ ...toLocalProfileRecord(publicProfile, 'sig'), mode: 'secret' })
    )
    expect(loadProfileRecord(store)).toBeNull()

    store.setItem(
      PROFILE_RECORD_KEY,
      JSON.stringify({
        ...toLocalProfileRecord(publicProfile, 'sig'),
        publicKey: { kty: 'EC', crv: 'P-256', x: 'short', y: 'B'.repeat(43) }
      })
    )
    expect(loadProfileRecord(store)).toBeNull()
  })

  it('clearProfileRecord removes the record', () => {
    const store = memoryStorage()
    saveProfileRecord(toLocalProfileRecord(publicProfile, 'sig'), store)
    clearProfileRecord(store)
    expect(loadProfileRecord(store)).toBeNull()
    expect(store.getItem(PROFILE_RECORD_KEY)).toBeNull()
  })

  it('returns false and warns when the profile cannot be persisted', () => {
    const store = memoryStorage()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(store, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    expect(saveProfileRecord(toLocalProfileRecord(publicProfile, 'sig'), store)).toBe(false)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})
