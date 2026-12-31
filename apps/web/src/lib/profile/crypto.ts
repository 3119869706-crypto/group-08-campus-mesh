import {
  formatIdentityCode,
  profileSigningPayload,
  type ProfilePayload,
  type ProfilePublicJwk
} from '@campusmesh/shared'

/** Web Crypto 的 ECDSA P-256 参数。 */
const ECDSA_KEY_ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256' } as const
const ECDSA_SIGN_ALGORITHM = { name: 'ECDSA', hash: 'SHA-256' } as const
/** P-256 坐标固定 32 字节 → base64url 43 字符。 */
const P256_COORDINATE = /^[A-Za-z0-9_-]{43}$/
const BASE64URL = /^[A-Za-z0-9_-]+$/

export interface ProfileKeyPair {
  publicKey: CryptoKey
  privateKey: CryptoKey
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) {
    throw new Error('WEB_CRYPTO_UNAVAILABLE')
  }
  return subtle
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = ''
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0')
  return hex
}

function isCryptoKey(value: CryptoKey | ProfilePublicJwk): value is CryptoKey {
  return (
    typeof value === 'object' &&
    value !== null &&
    'algorithm' in value &&
    'type' in value &&
    'usages' in value &&
    'extractable' in value
  )
}

/** base64url（无填充）编码。ECDSA P-256 原始签名 64 字节 → 86 个字符。 */
export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

// 返回类型交给推断：新版 TS 会推出 Uint8Array<ArrayBuffer>，可直接作为 Web Crypto 的 BufferSource。
export function base64UrlDecode(text: string) {
  if (!BASE64URL.test(text)) {
    throw new Error('INVALID_BASE64URL')
  }
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/**
 * 仅保留 P-256 公钥 JWK 的公开字段（kty/crv/x/y），去掉 ext/key_ops/alg 等可变属性。
 * 身份码由 kty/crv/x/y 经 SPKI 决定，与这些附加字段无关。
 */
export function canonicalizePublicJwk(jwk: ProfilePublicJwk | JsonWebKey): ProfilePublicJwk {
  if (
    !jwk ||
    jwk.kty !== 'EC' ||
    jwk.crv !== 'P-256' ||
    typeof jwk.x !== 'string' ||
    typeof jwk.y !== 'string' ||
    !P256_COORDINATE.test(jwk.x) ||
    !P256_COORDINATE.test(jwk.y)
  ) {
    throw new Error('INVALID_PUBLIC_JWK')
  }
  return { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }
}

/**
 * 生成资料密钥对（ECDSA P-256 / SHA-256）。
 *
 * 浏览器规范中 generateKey 的 extractable 同时作用于公钥和私钥。为了既能把公钥导出为
 * JWK，又保证私钥不可导出：先生成可导出的临时密钥对，只导出公钥 JWK 与私钥 PKCS#8，
 * 再以 extractable=false 重新导入私钥，随后丢弃临时对象。
 * 返回的私钥 extractable === false，不能再被 exportKey；公钥保持可导出以便持久化 JWK。
 */
export async function generateProfileKeyPair(
  subtle: SubtleCrypto = getSubtle()
): Promise<ProfileKeyPair> {
  const temporary = (await subtle.generateKey(ECDSA_KEY_ALGORITHM, true, [
    'sign',
    'verify'
  ])) as CryptoKeyPair
  const publicJwk = await subtle.exportKey('jwk', temporary.publicKey)
  const pkcs8 = await subtle.exportKey('pkcs8', temporary.privateKey)
  const privateKey = await subtle.importKey('pkcs8', pkcs8, ECDSA_KEY_ALGORITHM, false, ['sign'])
  const publicKey = await subtle.importKey('jwk', publicJwk, ECDSA_KEY_ALGORITHM, true, ['verify'])
  return { publicKey, privateKey }
}

/** 导出规范化后的公钥 JWK（可直接写入 localStorage 并发送给服务端）。 */
export async function exportPublicJwk(
  publicKey: CryptoKey,
  subtle: SubtleCrypto = getSubtle()
): Promise<ProfilePublicJwk> {
  return canonicalizePublicJwk(await subtle.exportKey('jwk', publicKey))
}

/**
 * 由公钥计算身份特征码：SHA-256(SubjectPublicKeyInfo DER) 的前 12 位十六进制。
 * 与服务端 deriveIdentityCode 使用完全相同的字节序列，因此结果必然一致。
 */
export async function computeIdentityCode(
  publicKey: CryptoKey | ProfilePublicJwk,
  subtle: SubtleCrypto = getSubtle()
): Promise<string> {
  const key = isCryptoKey(publicKey)
    ? publicKey
    : await subtle.importKey('jwk', publicKey, ECDSA_KEY_ALGORITHM, true, ['verify'])
  const spki = await subtle.exportKey('spki', key)
  const digest = await subtle.digest('SHA-256', spki)
  return formatIdentityCode(bytesToHex(new Uint8Array(digest)))
}

/**
 * 签名资料。载荷为 `CampusMeshProfile:v1\n` + 固定字段顺序的规范化 JSON（UTF-8）。
 * 浏览器 Web Crypto 的 ECDSA 签名输出 r||s 原始字节，服务端以 ieee-p1363 方式验签。
 */
export async function signProfile(
  profile: ProfilePayload,
  privateKey: CryptoKey,
  subtle: SubtleCrypto = getSubtle()
): Promise<string> {
  const data = new TextEncoder().encode(profileSigningPayload(profile))
  const signature = await subtle.sign(ECDSA_SIGN_ALGORITHM, privateKey, data)
  return base64UrlEncode(new Uint8Array(signature))
}

/**
 * 用公钥校验资料签名（用于本机复验保存过的快照或测试/诊断）。
 * 任何格式或验签错误都返回 false，不抛出。
 */
export async function verifyProfileSignature(
  profile: ProfilePayload,
  signature: string,
  publicKey: CryptoKey | ProfilePublicJwk,
  subtle: SubtleCrypto = getSubtle()
): Promise<boolean> {
  try {
    const key = isCryptoKey(publicKey)
      ? publicKey
      : await subtle.importKey('jwk', publicKey, ECDSA_KEY_ALGORITHM, true, ['verify'])
    const data = new TextEncoder().encode(profileSigningPayload(profile))
    return await subtle.verify(ECDSA_SIGN_ALGORITHM, key, base64UrlDecode(signature), data)
  } catch {
    return false
  }
}
