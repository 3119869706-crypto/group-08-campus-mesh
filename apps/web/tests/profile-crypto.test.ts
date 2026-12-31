import { describe, expect, it } from 'vitest'
import {
  IDENTITY_CODE_PATTERN,
  canonicalProfileJson,
  formatIdentityCode,
  type ProfilePayload
} from '@campusmesh/shared'
import {
  base64UrlDecode,
  base64UrlEncode,
  canonicalizePublicJwk,
  computeIdentityCode,
  exportPublicJwk,
  generateProfileKeyPair,
  signProfile,
  verifyProfileSignature
} from '../src/lib/profile/crypto'

const subtleAvailable = typeof globalThis.crypto?.subtle !== 'undefined'

function makePayload(code: string, patch: Partial<ProfilePayload> = {}): ProfilePayload {
  return {
    code,
    displayName: '林同学',
    school: '计算机信息工程学院',
    major: '软件工程',
    grade: '2024 级',
    bio: '喜欢开源',
    mode: 'public',
    ...patch
  }
}

describe('base64url helpers', () => {
  it('encodes without padding or unsafe characters and round-trips', () => {
    const bytes = new Uint8Array([0, 1, 250, 251, 252, 253, 254, 255, 62, 63])
    const encoded = base64UrlEncode(bytes)
    expect(encoded).not.toMatch(/[+/=]/)
    expect(Array.from(base64UrlDecode(encoded))).toEqual(Array.from(bytes))
  })

  it('rejects invalid base64url input', () => {
    expect(() => base64UrlDecode('abc+def')).toThrow('INVALID_BASE64URL')
    expect(() => base64UrlDecode('abc def')).toThrow('INVALID_BASE64URL')
  })
})

describe('public JWK canonicalization', () => {
  it('keeps only kty/crv/x/y and drops ext/key_ops/alg', () => {
    const x = 'A'.repeat(43)
    const y = 'B'.repeat(43)
    expect(
      canonicalizePublicJwk({
        kty: 'EC',
        crv: 'P-256',
        x,
        y,
        ext: true,
        key_ops: ['verify'],
        alg: 'ES256'
      })
    ).toEqual({ kty: 'EC', crv: 'P-256', x, y })
  })

  it('rejects other curves, malformed coordinates and missing coordinates', () => {
    const x = 'A'.repeat(43)
    const y = 'B'.repeat(43)
    expect(() => canonicalizePublicJwk({ kty: 'EC', crv: 'P-384', x, y } as never)).toThrow(
      'INVALID_PUBLIC_JWK'
    )
    expect(() => canonicalizePublicJwk({ kty: 'EC', crv: 'P-256', x: 'short', y })).toThrow(
      'INVALID_PUBLIC_JWK'
    )
    expect(() => canonicalizePublicJwk({ kty: 'RSA', crv: 'P-256', x, y } as never)).toThrow(
      'INVALID_PUBLIC_JWK'
    )
  })
})

describe.skipIf(!subtleAvailable)('ECDSA P-256 profile keys and signatures (Web Crypto)', () => {
  it('generates a non-extractable private key and an exportable public key', async () => {
    const pair = await generateProfileKeyPair()
    expect(pair.privateKey.extractable).toBe(false)
    expect(pair.publicKey.extractable).toBe(true)
    expect(pair.privateKey.type).toBe('private')
    expect(pair.publicKey.type).toBe('public')
    expect(pair.privateKey.usages).toContain('sign')
    expect(pair.publicKey.usages).toContain('verify')
    expect(pair.privateKey.algorithm).toMatchObject({ name: 'ECDSA', namedCurve: 'P-256' })

    // 真实不可导出：无法把私钥导出成 PKCS#8 / JWK
    await expect(crypto.subtle.exportKey('pkcs8', pair.privateKey)).rejects.toThrow()
    await expect(crypto.subtle.exportKey('jwk', pair.privateKey)).rejects.toThrow()

    const jwk = await exportPublicJwk(pair.publicKey)
    expect(Object.keys(jwk).sort()).toEqual(['crv', 'kty', 'x', 'y'])
    expect(jwk).toMatchObject({ kty: 'EC', crv: 'P-256' })
    expect(jwk.x).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(jwk.y).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect('d' in jwk).toBe(false)
  })

  it('derives a deterministic identity code from the public key that matches SHA-256(SPKI)', async () => {
    const pair = await generateProfileKeyPair()
    const code = await computeIdentityCode(pair.publicKey)
    expect(IDENTITY_CODE_PATTERN.test(code)).toBe(true)

    const spki = await crypto.subtle.exportKey('spki', pair.publicKey)
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', spki))
    const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
    expect(code).toBe(formatIdentityCode(hex))

    // 重复计算（包括从 JWK 重新导入公钥）结果不变
    const jwk = await exportPublicJwk(pair.publicKey)
    expect(await computeIdentityCode(pair.publicKey)).toBe(code)
    expect(await computeIdentityCode(jwk)).toBe(code)
  })

  it('gives different codes to different keys and keeps the code when profile fields change', async () => {
    const a = await generateProfileKeyPair()
    const b = await generateProfileKeyPair()
    const codeA = await computeIdentityCode(a.publicKey)
    const codeB = await computeIdentityCode(b.publicKey)
    expect(codeA).not.toBe(codeB)

    // 身份码只来自公钥：同一个 code 配上不同可编辑字段，code 不变
    const first = makePayload(codeA, { displayName: '甲' })
    const second = makePayload(codeA, { displayName: '乙', bio: '完全不同的简介', mode: 'anonymous' })
    expect(first.code).toBe(second.code)
    expect(canonicalProfileJson(first)).not.toBe(canonicalProfileJson(second))
  })

  it('signs and verifies profile payloads; tampering with any signed field fails', async () => {
    const pair = await generateProfileKeyPair()
    const code = await computeIdentityCode(pair.publicKey)
    const payload = makePayload(code)
    const signature = await signProfile(payload, pair.privateKey)

    // 浏览器 ECDSA P-256 签名是 64 字节 r||s，base64url 后 86 个字符
    expect(signature).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(base64UrlDecode(signature)).toHaveLength(64)
    expect(signature).toHaveLength(86)

    expect(await verifyProfileSignature(payload, signature, pair.publicKey)).toBe(true)
    expect(await verifyProfileSignature(payload, signature, await exportPublicJwk(pair.publicKey))).toBe(true)

    expect(
      await verifyProfileSignature({ ...payload, displayName: '冒名者' }, signature, pair.publicKey)
    ).toBe(false)
    expect(
      await verifyProfileSignature({ ...payload, mode: 'anonymous' }, signature, pair.publicKey)
    ).toBe(false)
    expect(
      await verifyProfileSignature({ ...payload, code: 'CM-0000-0000-0000' }, signature, pair.publicKey)
    ).toBe(false)

    const other = await generateProfileKeyPair()
    expect(await verifyProfileSignature(payload, signature, other.publicKey)).toBe(false)
    expect(await verifyProfileSignature(payload, 'not-a-signature', pair.publicKey)).toBe(false)
  })

  it('requires the CampusMeshProfile:v1 context, not a bare canonical JSON signature', async () => {
    const pair = await generateProfileKeyPair()
    const code = await computeIdentityCode(pair.publicKey)
    const payload = makePayload(code)
    const rawJson = new TextEncoder().encode(canonicalProfileJson(payload))
    const signature = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      pair.privateKey,
      rawJson
    )
    expect(
      await verifyProfileSignature(payload, base64UrlEncode(new Uint8Array(signature)), pair.publicKey)
    ).toBe(false)

    const signedWithPrefix = await signProfile(payload, pair.privateKey)
    expect(await verifyProfileSignature(payload, signedWithPrefix, pair.publicKey)).toBe(true)
  })

  it('separates public and anonymous mode signatures', async () => {
    const pair = await generateProfileKeyPair()
    const code = await computeIdentityCode(pair.publicKey)
    const publicPayload = makePayload(code, { mode: 'public' })
    const anonymousPayload = makePayload(code, { mode: 'anonymous' })
    const publicSignature = await signProfile(publicPayload, pair.privateKey)

    expect(await verifyProfileSignature(publicPayload, publicSignature, pair.publicKey)).toBe(true)
    expect(await verifyProfileSignature(anonymousPayload, publicSignature, pair.publicKey)).toBe(false)

    const anonymousSignature = await signProfile(anonymousPayload, pair.privateKey)
    expect(await verifyProfileSignature(anonymousPayload, anonymousSignature, pair.publicKey)).toBe(true)
  })
})
