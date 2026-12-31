import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProfileRegistration } from '@campusmesh/shared'
import { createPostApi, fetchPublicProfile, postComment, saveProfileApi } from '../src/api'
import { saveWallIdentity } from '../src/lib/profile/store'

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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  fetchMock = vi.fn(async () => jsonResponse({ id: 1 }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function lastRequest(): { url: string; init: RequestInit } {
  const call = fetchMock.mock.calls.at(-1)
  if (!call) throw new Error('fetch 未被调用')
  return { url: String(call[0]), init: (call[1] ?? {}) as RequestInit }
}

function headersOf(init: RequestInit): Record<string, string> {
  return (init.headers ?? {}) as Record<string, string>
}

const registration: ProfileRegistration = {
  anonId: 'u_aaaaaa',
  publicKey: { kty: 'EC', crv: 'P-256', x: 'A'.repeat(43), y: 'B'.repeat(43) },
  profile: {
    code: 'CM-A1B2-C3D4-E5F6',
    displayName: '林同学',
    school: '',
    major: '',
    grade: '',
    bio: '',
    mode: 'public'
  },
  signature: 'signature-value'
}

describe('API helper 自动附带 x-anon-token', () => {
  it('adds x-anon-token to write requests when an identity token is stored', async () => {
    saveWallIdentity({ anonId: 'u_aaaaaa', token: 'token-123' })

    await createPostApi({ tag: '树洞', content: '你好', anonId: 'u_aaaaaa' })
    let req = lastRequest()
    expect(req.url).toMatch(/\/wall\/posts$/)
    expect(req.init.method).toBe('POST')
    expect(headersOf(req.init)['x-anon-token']).toBe('token-123')

    await postComment(7, { anonId: 'u_aaaaaa', content: '评论' })
    req = lastRequest()
    expect(req.url).toMatch(/\/wall\/posts\/7\/comments$/)
    expect(headersOf(req.init)['x-anon-token']).toBe('token-123')

    await saveProfileApi(registration)
    req = lastRequest()
    expect(req.url).toMatch(/\/profile$/)
    expect(req.init.method).toBe('PUT')
    expect(headersOf(req.init)['x-anon-token']).toBe('token-123')
    const body = JSON.parse(String(req.init.body)) as ProfileRegistration
    expect(body.profile.mode).toBe('public')
    expect(body.publicKey).toEqual(registration.publicKey)
    expect(body.signature).toBe('signature-value')
  })

  it('omits x-anon-token on GET requests', async () => {
    saveWallIdentity({ anonId: 'u_aaaaaa', token: 'token-123' })
    await fetchPublicProfile('u_aaaaaa')
    const req = lastRequest()
    expect(req.url).toMatch(/\/profile\/u_aaaaaa$/)
    expect('x-anon-token' in headersOf(req.init)).toBe(false)
  })

  it('omits x-anon-token on writes when no token is stored (legacy/anonymous flow)', async () => {
    await createPostApi({ tag: '树洞', content: '匿名发帖', anonId: 'u_legacy' })
    const req = lastRequest()
    expect('x-anon-token' in headersOf(req.init)).toBe(false)
  })

  it('surfaces server 401 errors with their code (public-mode writes without token)', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        { code: 'TOKEN_REQUIRED', message: '公开资料模式需要本机身份令牌' },
        401
      )
    )
    await expect(
      createPostApi({ tag: '树洞', content: '公开发帖', anonId: 'u_public' })
    ).rejects.toMatchObject({
      status: 401,
      data: { code: 'TOKEN_REQUIRED' }
    })
  })
})
