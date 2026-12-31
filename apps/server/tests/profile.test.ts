import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHash, webcrypto } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import {
  formatIdentityCode,
  profileSigningPayload,
  type ProfilePayload,
  type ProfilePublicJwk,
  type PublicProfile
} from '@campusmesh/shared'
import { buildApp } from '../src/app'
import { resetStore } from '../src/store'

let app: FastifyInstance

const subtle = webcrypto.subtle
const encoder = new TextEncoder()

interface TestIdentity {
  anonId: string
  token: string
  nickname: string
  privateKey: CryptoKey
  privateKeyJwk: { d?: string }
  publicKeyJwk: ProfilePublicJwk
  code: string
}

beforeEach(async () => {
  resetStore()
  app = buildApp()
  await app.ready()
})

afterEach(async () => {
  await app.close()
})

/** 生成与浏览器 Web Crypto 相同格式的 P-256 密钥与身份码（测试独立计算，不复用服务端实现）。 */
async function createKeyMaterial(): Promise<Pick<TestIdentity, 'privateKey' | 'privateKeyJwk' | 'publicKeyJwk' | 'code'>> {
  const pair = (await subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  )) as CryptoKeyPair
  const exported = await subtle.exportKey('jwk', pair.publicKey)
  if (typeof exported.x !== 'string' || typeof exported.y !== 'string') {
    throw new Error('Web Crypto 未返回预期的 P-256 公钥 JWK')
  }
  const publicKeyJwk: ProfilePublicJwk = {
    kty: 'EC',
    crv: 'P-256',
    x: exported.x,
    y: exported.y
  }
  const spki = await subtle.exportKey('spki', pair.publicKey)
  const code = formatIdentityCode(
    createHash('sha256').update(Buffer.from(spki)).digest('hex')
  )
  const privateKeyJwk = await subtle.exportKey('jwk', pair.privateKey)
  return { privateKey: pair.privateKey, privateKeyJwk, publicKeyJwk, code }
}

async function makeIdentity(nickname?: string): Promise<TestIdentity> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/anonymous',
    payload: nickname ? { nickname } : {}
  })
  const data = res.json()
  const keys = await createKeyMaterial()
  return {
    anonId: data.anonId,
    token: data.token,
    nickname: data.nickname,
    ...keys
  }
}

function makeProfile(identity: TestIdentity, patch: Partial<ProfilePayload> = {}): ProfilePayload {
  return {
    code: identity.code,
    displayName: '林同学',
    school: '计算机信息工程学院',
    major: '软件工程',
    grade: '2024 级',
    bio: '喜欢开源与校园墙',
    mode: 'public',
    ...patch
  }
}

/** 使用浏览器同款 Web Crypto 签名：ECDSA P-256 / SHA-256，输出 base64url 的 r||s。 */
async function signWith(privateKey: CryptoKey, payload: ProfilePayload): Promise<string> {
  const signature = await subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    encoder.encode(profileSigningPayload(payload))
  )
  return Buffer.from(new Uint8Array(signature)).toString('base64url')
}

async function submitProfile(
  identity: TestIdentity,
  profile: ProfilePayload,
  options: {
    signature?: string
    publicKey?: unknown
    anonId?: string
  } = {}
) {
  const signature = options.signature ?? (await signWith(identity.privateKey, profile))
  return app.inject({
    method: 'PUT',
    url: '/api/v1/profile',
    payload: {
      anonId: options.anonId ?? identity.anonId,
      publicKey: options.publicKey ?? identity.publicKeyJwk,
      profile,
      signature
    }
  })
}

async function registerProfile(
  identity: TestIdentity,
  patch: Partial<ProfilePayload> = {}
): Promise<PublicProfile> {
  const res = await submitProfile(identity, makeProfile(identity, patch))
  expect(res.statusCode).toBe(200)
  return res.json() as PublicProfile
}

async function postAs(identity: TestIdentity, options: { token?: string; content?: string } = {}) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/wall/posts',
    payload: { anonId: identity.anonId, content: options.content ?? '公开资料测试贴', tag: '树洞' },
    headers: options.token ? { 'x-anon-token': options.token } : undefined
  })
}

async function commentAs(
  identity: TestIdentity,
  postId: number,
  options: { token?: string; content?: string } = {}
) {
  return app.inject({
    method: 'POST',
    url: `/api/v1/wall/posts/${postId}/comments`,
    payload: { anonId: identity.anonId, content: options.content ?? '公开资料测试评论' },
    headers: options.token ? { 'x-anon-token': options.token } : undefined
  })
}

describe('PUT /api/v1/profile：签名验证与注册', () => {
  it('registers a signed public profile, returns the public view and serves it via GET', async () => {
    const identity = await makeIdentity('匿名昵称')
    const profile = makeProfile(identity)
    const res = await submitProfile(identity, profile)
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body).toMatchObject({
      anonId: identity.anonId,
      code: identity.code,
      displayName: '林同学',
      school: '计算机信息工程学院',
      major: '软件工程',
      grade: '2024 级',
      bio: '喜欢开源与校园墙',
      mode: 'public',
      publicKey: identity.publicKeyJwk
    })
    expect(typeof body.updatedAt).toBe('string')
    expect(body.signature).toBeUndefined()

    const fetched = await app.inject({
      method: 'GET',
      url: `/api/v1/profile/${identity.anonId}`
    })
    expect(fetched.statusCode).toBe(200)
    expect(fetched.json()).toMatchObject({
      anonId: identity.anonId,
      code: identity.code,
      displayName: '林同学',
      mode: 'public'
    })
    expect(fetched.json().signature).toBeUndefined()
  })

  it('accepts POST as a registration alias', async () => {
    const identity = await makeIdentity()
    const profile = makeProfile(identity)
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/profile',
      payload: {
        anonId: identity.anonId,
        publicKey: identity.publicKeyJwk,
        profile,
        signature: await signWith(identity.privateKey, profile)
      }
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().code).toBe(identity.code)
  })

  it('rejects a profile tampered with after signing (invalid signature)', async () => {
    const identity = await makeIdentity()
    const signed = makeProfile(identity)
    const signature = await signWith(identity.privateKey, signed)
    const tampered: ProfilePayload = { ...signed, displayName: '冒名者' }
    const res = await submitProfile(identity, tampered, { signature })
    expect(res.statusCode).toBe(401)
    expect(res.json().code).toBe('INVALID_SIGNATURE')

    const notStored = await app.inject({
      method: 'GET',
      url: `/api/v1/profile/${identity.anonId}`
    })
    expect(notStored.statusCode).toBe(404)
  })

  it('rejects a signature produced by a different private key', async () => {
    const identity = await makeIdentity()
    const other = await makeIdentity()
    const profile = makeProfile(identity)
    const res = await submitProfile(identity, profile, {
      signature: await signWith(other.privateKey, profile)
    })
    expect(res.statusCode).toBe(401)
    expect(res.json().code).toBe('INVALID_SIGNATURE')
  })

  it('rejects a code that does not match the public key', async () => {
    const identity = await makeIdentity()
    const other = await makeIdentity()
    const profile = makeProfile(identity, { code: other.code })
    const res = await submitProfile(identity, profile)
    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('PROFILE_CODE_MISMATCH')
  })

  it('rejects a public key JWK that carries the private component d', async () => {
    const identity = await makeIdentity()
    const profile = makeProfile(identity)
    const res = await submitProfile(identity, profile, {
      publicKey: { ...identity.publicKeyJwk, d: identity.privateKeyJwk.d }
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('INVALID_PUBLIC_KEY')
  })

  it('rejects registration for an anonId that was never created', async () => {
    const identity = await makeIdentity()
    const profile = makeProfile(identity)
    const res = await submitProfile(identity, profile, { anonId: 'u_ffffff' })
    expect(res.statusCode).toBe(401)
    expect(res.json().code).toBe('NOT_AUTHENTICATED')
  })

  it('validates profile fields before storing anything', async () => {
    const identity = await makeIdentity()
    const base = makeProfile(identity)

    const emptyName = await submitProfile(identity, { ...base, displayName: '   ' })
    expect(emptyName.statusCode).toBe(400)
    expect(emptyName.json().code).toBe('INVALID_PROFILE')

    const longName = await submitProfile(identity, { ...base, displayName: '名'.repeat(25) })
    expect(longName.statusCode).toBe(400)
    expect(longName.json().code).toBe('PROFILE_TOO_LONG')

    const longBio = await submitProfile(identity, { ...base, bio: '简'.repeat(201) })
    expect(longBio.statusCode).toBe(400)
    expect(longBio.json().code).toBe('PROFILE_TOO_LONG')

    const badMode = { ...base, mode: 'secret' }
    const badModeRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/profile',
      payload: {
        anonId: identity.anonId,
        publicKey: identity.publicKeyJwk,
        profile: badMode,
        signature: await signWith(identity.privateKey, badMode as unknown as ProfilePayload)
      }
    })
    expect(badModeRes.statusCode).toBe(400)
    expect(badModeRes.json().code).toBe('INVALID_PROFILE_MODE')
  })

  it('trims optional text and normalizes omitted fields to empty strings', async () => {
    const identity = await makeIdentity()
    const rawProfile = makeProfile(identity, {
      displayName: '  林同学  ',
      school: '  计算机信息工程学院 ',
      major: '',
      grade: '',
      bio: '  简介  '
    })
    // 客户端按 trim 后的值签名并提交原始输入；服务端必须先规范化再验签。
    const normalized = {
      ...rawProfile,
      displayName: '林同学',
      school: '计算机信息工程学院',
      bio: '简介'
    }
    const res = await submitProfile(identity, rawProfile, {
      signature: await signWith(identity.privateKey, normalized)
    })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({
      displayName: '林同学',
      school: '计算机信息工程学院',
      major: '',
      grade: '',
      bio: '简介'
    })
  })
})

describe('身份特征码：确定性、绑定公钥与抗顶替', () => {
  it('keeps the identity code stable when editable fields change, and differs across keys', async () => {
    const identity = await makeIdentity()
    const first = await registerProfile(identity, { displayName: '甲同学', mode: 'public' })
    const second = await registerProfile(identity, {
      displayName: '乙同学',
      school: '外国语学院',
      major: '英语',
      grade: '2023 级',
      bio: '换了一段简介',
      mode: 'public'
    })

    expect(first.code).toBe(identity.code)
    expect(second.code).toBe(identity.code)
    expect(identity.code).toMatch(/^CM-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/)

    // 重新计算公钥指纹，确认与服务端下发的身份码一致
    const spki = await subtle.exportKey('spki', (await subtle.importKey(
      'jwk',
      identity.publicKeyJwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['verify']
    )))
    const independentCode = formatIdentityCode(
      createHash('sha256').update(Buffer.from(spki)).digest('hex')
    )
    expect(independentCode).toBe(identity.code)

    const other = await makeIdentity()
    expect(other.code).not.toBe(identity.code)
  })

  it('rejects another anonId trying to take over an existing code, even with a valid signature', async () => {
    const owner = await makeIdentity('原主人')
    const attacker = await makeIdentity('冒充者')
    const ownerProfile = makeProfile(owner)
    expect((await submitProfile(owner, ownerProfile)).statusCode).toBe(200)

    // 攻击者拿到原主人的公钥和私钥签名（例如重放或私钥泄露），用自己的 anonId 注册相同身份码
    const forged = { ...ownerProfile, displayName: '冒充者改名' }
    const res = await submitProfile(attacker, forged, {
      publicKey: owner.publicKeyJwk,
      signature: await signWith(owner.privateKey, forged)
    })
    expect(res.statusCode).toBe(409)
    expect(res.json().code).toBe('PROFILE_CODE_TAKEN')

    // 原主人的资料未被覆盖
    const stored = await app.inject({ method: 'GET', url: `/api/v1/profile/${owner.anonId}` })
    expect(stored.json().displayName).toBe('林同学')
    const attackerLookup = await app.inject({
      method: 'GET',
      url: `/api/v1/profile/${attacker.anonId}`
    })
    expect(attackerLookup.statusCode).toBe(404)
  })

  it('rejects reusing an existing code with a different public key', async () => {
    const owner = await makeIdentity()
    const attackerKey = await createKeyMaterial()
    const profile = makeProfile(owner)
    expect((await submitProfile(owner, profile)).statusCode).toBe(200)

    // 用自己的密钥生成资料，却填写原主人的身份码
    const res = await app.inject({
      method: 'PUT',
      url: '/api/v1/profile',
      payload: {
        anonId: owner.anonId,
        publicKey: attackerKey.publicKeyJwk,
        profile: { ...profile, code: owner.code },
        signature: await signWith(attackerKey.privateKey, { ...profile, code: owner.code })
      }
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('PROFILE_CODE_MISMATCH')
  })

  it('rejects changing the key (and therefore code) for an already bound anonId', async () => {
    const identity = await makeIdentity()
    expect((await submitProfile(identity, makeProfile(identity))).statusCode).toBe(200)

    const newKeys = await createKeyMaterial()
    const newProfile: ProfilePayload = {
      code: newKeys.code,
      displayName: '换了把钥匙',
      school: '',
      major: '',
      grade: '',
      bio: '',
      mode: 'public'
    }
    const res = await app.inject({
      method: 'PUT',
      url: '/api/v1/profile',
      payload: {
        anonId: identity.anonId,
        publicKey: newKeys.publicKeyJwk,
        profile: newProfile,
        signature: await signWith(newKeys.privateKey, newProfile)
      }
    })
    expect(res.statusCode).toBe(409)
    expect(res.json().code).toBe('PROFILE_KEY_MISMATCH')

    // 原密钥仍可更新资料，身份码保持不变
    const stillOwner = await submitProfile(
      identity,
      makeProfile(identity, { displayName: '仍是原身份', mode: 'public' })
    )
    expect(stillOwner.statusCode).toBe(200)
    expect(stillOwner.json().code).toBe(identity.code)
  })
})

describe('模式切换与签名', () => {
  it('signs the mode, updates it only with a fresh signature, and hides anonymous profiles from GET', async () => {
    const identity = await makeIdentity('匿名同学#0001')

    const anonymous = await registerProfile(identity, {
      displayName: '资料里的名字',
      mode: 'anonymous'
    })
    expect(anonymous.mode).toBe('anonymous')
    const hidden = await app.inject({ method: 'GET', url: `/api/v1/profile/${identity.anonId}` })
    expect(hidden.statusCode).toBe(404)

    // 未重新签名的模式切换（沿用匿名模式签名）必须被拒绝
    const publicProfile = makeProfile(identity, { mode: 'public' })
    const staleSignature = await signWith(identity.privateKey, makeProfile(identity, { mode: 'anonymous' }))
    const stale = await submitProfile(identity, publicProfile, { signature: staleSignature })
    expect(stale.statusCode).toBe(401)
    expect(stale.json().code).toBe('INVALID_SIGNATURE')
    const stillAnonymous = await app.inject({
      method: 'GET',
      url: `/api/v1/profile/${identity.anonId}`
    })
    expect(stillAnonymous.statusCode).toBe(404)

    // 重新签名后可公开
    const madePublic = await submitProfile(identity, publicProfile)
    expect(madePublic.statusCode).toBe(200)
    expect(madePublic.json().mode).toBe('public')
    expect(madePublic.json().code).toBe(identity.code)
    const visible = await app.inject({ method: 'GET', url: `/api/v1/profile/${identity.anonId}` })
    expect(visible.statusCode).toBe(200)
    expect(visible.json().mode).toBe('public')

    // 切回匿名模式同样需要签名
    const backToAnonymous = await registerProfile(identity, {
      displayName: '资料里的名字',
      mode: 'anonymous'
    })
    expect(backToAnonymous.mode).toBe('anonymous')
    expect(
      (await app.inject({ method: 'GET', url: `/api/v1/profile/${identity.anonId}` })).statusCode
    ).toBe(404)
  })
})

describe('公开资料模式写操作必须携带 x-anon-token', () => {
  it('rejects a public-mode post without a token and with a wrong token (401)', async () => {
    const identity = await makeIdentity()
    await registerProfile(identity, { displayName: '公开同学', mode: 'public' })

    const missing = await postAs(identity)
    expect(missing.statusCode).toBe(401)
    expect(missing.json().code).toBe('TOKEN_REQUIRED')

    const wrong = await postAs(identity, { token: 'not-the-right-token' })
    expect(wrong.statusCode).toBe(401)
    expect(wrong.json().code).toBe('INVALID_TOKEN')

    const list = await app.inject({ method: 'GET', url: '/api/v1/wall/posts' })
    expect(list.json().total).toBe(0)
  })

  it('uses the profile displayName and identity code for public-mode post and comment with a matching token', async () => {
    const identity = await makeIdentity('匿名昵称')
    await registerProfile(identity, { displayName: '公开同学', mode: 'public' })

    const postRes = await postAs(identity, { token: identity.token, content: '带身份码的公开帖' })
    expect(postRes.statusCode).toBe(201)
    const post = postRes.json()
    expect(post.authorAnonId).toBe(identity.anonId)
    expect(post.authorName).toBe('公开同学')
    expect(post.authorCode).toBe(identity.code)

    const postList = await app.inject({ method: 'GET', url: '/api/v1/wall/posts' })
    expect(postList.json().items[0]).toMatchObject({
      authorName: '公开同学',
      authorCode: identity.code
    })

    const commentRes = await commentAs(identity, post.id, {
      token: identity.token,
      content: '公开评论'
    })
    expect(commentRes.statusCode).toBe(201)
    expect(commentRes.json()).toMatchObject({
      authorName: '公开同学',
      authorCode: identity.code
    })

    const comments = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts/${post.id}/comments`
    })
    expect(comments.json().items[0]).toMatchObject({
      authorName: '公开同学',
      authorCode: identity.code
    })
  })

  it('rejects a public-mode comment without a token (401) but accepts it with the token', async () => {
    const author = await makeIdentity()
    await registerProfile(author, { displayName: '公开楼主', mode: 'public' })
    const postRes = await postAs(author, { token: author.token })
    expect(postRes.statusCode).toBe(201)
    const postId = postRes.json().id

    const commenter = await makeIdentity()
    await registerProfile(commenter, { displayName: '公开评论者', mode: 'public' })

    const noToken = await commentAs(commenter, postId)
    expect(noToken.statusCode).toBe(401)
    expect(noToken.json().code).toBe('TOKEN_REQUIRED')

    const withToken = await commentAs(commenter, postId, { token: commenter.token })
    expect(withToken.statusCode).toBe(201)
    expect(withToken.json().authorCode).toBe(commenter.code)

    const comments = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts/${postId}/comments`
    })
    expect(comments.json().total).toBe(1)
  })

  it('keeps anonymous-mode writes tokenless and unchanged (nickname only, no code)', async () => {
    const identity = await makeIdentity('匿名同学#ABCD')
    await registerProfile(identity, { displayName: '不想公开的名字', mode: 'anonymous' })

    const postRes = await postAs(identity)
    expect(postRes.statusCode).toBe(201)
    const post = postRes.json()
    expect(post.authorName).toBe('匿名同学#ABCD')
    expect(post.authorCode).toBeUndefined()
    expect('authorCode' in post).toBe(false)

    // 匿名模式下即使带了错误令牌也不会被拒绝（服务端忽略令牌）
    const postWithBogusToken = await postAs(identity, { token: 'bogus-token' })
    expect(postWithBogusToken.statusCode).toBe(201)
    expect(postWithBogusToken.json().authorCode).toBeUndefined()

    const commentRes = await commentAs(identity, post.id)
    expect(commentRes.statusCode).toBe(201)
    expect(commentRes.json().authorName).toBe('匿名同学#ABCD')
    expect(commentRes.json().authorCode).toBeUndefined()
  })

  it('keeps legacy users without any profile working without a token', async () => {
    const identity = await makeIdentity('老用户')
    const postRes = await postAs(identity)
    expect(postRes.statusCode).toBe(201)
    expect(postRes.json().authorName).toBe('老用户')
    expect(postRes.json().authorCode).toBeUndefined()

    const commentRes = await commentAs(identity, postRes.json().id)
    expect(commentRes.statusCode).toBe(201)
    expect(commentRes.json().authorCode).toBeUndefined()
  })

  it('does not rewrite existing posts when the profile or mode changes later', async () => {
    const identity = await makeIdentity('匿名昵称')
    await registerProfile(identity, { displayName: '公开同学', mode: 'public' })
    const firstPost = await postAs(identity, { token: identity.token, content: '旧帖' })
    expect(firstPost.statusCode).toBe(201)
    const firstId = firstPost.json().id

    // 切换为匿名模式（重新签名）并修改昵称
    await registerProfile(identity, { displayName: '改名后的同学', mode: 'anonymous' })

    // 旧帖保持公开模式时的署名与身份码
    const oldPost = await app.inject({ method: 'GET', url: `/api/v1/wall/posts/${firstId}` })
    expect(oldPost.json()).toMatchObject({
      authorName: '公开同学',
      authorCode: identity.code
    })

    // 新帖不带令牌也能发（匿名模式），署名为匿名昵称且无身份码
    const newPost = await postAs(identity, { content: '新帖' })
    expect(newPost.statusCode).toBe(201)
    expect(newPost.json().authorName).toBe('匿名昵称')
    expect(newPost.json().authorCode).toBeUndefined()

    // 再切回公开模式，旧帖仍然不变，新帖开始带身份码
    await registerProfile(identity, { displayName: '再次公开', mode: 'public' })
    const oldPostAgain = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts/${firstId}`
    })
    expect(oldPostAgain.json().authorCode).toBe(identity.code)
    const publicPost = await postAs(identity, { token: identity.token, content: '再次公开帖' })
    expect(publicPost.statusCode).toBe(201)
    expect(publicPost.json()).toMatchObject({
      authorName: '再次公开',
      authorCode: identity.code
    })
  })

  it('only requires the token for the owning anonId (another token is rejected)', async () => {
    const owner = await makeIdentity()
    const other = await makeIdentity()
    await registerProfile(owner, { displayName: '公开同学', mode: 'public' })
    const post = await postAs(owner)
    // 先用合法令牌发帖，确保身份本身可用
    const ok = await postAs(owner, { token: owner.token })
    expect(ok.statusCode).toBe(201)
    expect(post.statusCode).toBe(401)

    const stolenToken = await postAs(owner, { token: other.token })
    expect(stolenToken.statusCode).toBe(401)
    expect(stolenToken.json().code).toBe('INVALID_TOKEN')
  })
})
