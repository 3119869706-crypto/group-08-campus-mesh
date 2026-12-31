import {
  createHash,
  createPublicKey,
  verify as verifySignature,
  type JsonWebKey
} from 'node:crypto'
import {
  formatIdentityCode,
  IDENTITY_CODE_PATTERN,
  PROFILE_FIELD_LIMITS,
  profileSigningPayload,
  type ProfilePayload,
  type ProfilePublicJwk,
  type PublicProfile
} from '@campusmesh/shared'
import {
  getProfile,
  getProfileByCode,
  getUser,
  saveProfile,
  toPublicProfile,
  type StoredProfile
} from '../store'

/** P-256 的 x/y 坐标固定为 32 字节，base64url 编码后长度为 43。 */
const P256_COORDINATE = /^[A-Za-z0-9_-]{43}$/
const BASE64URL = /^[A-Za-z0-9_-]+$/
/** Web Crypto 的 ECDSA 签名是 r||s（IEEE P1363），P-256 固定 64 字节。 */
const ECDSA_RAW_SIGNATURE_BYTES = 64

/** 资料接口的业务错误，路由层据此映射 HTTP 状态码。 */
export class ProfileRequestError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ProfileRequestError'
    this.status = status
    this.code = code
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function publicKeyObject(jwk: ProfilePublicJwk) {
  // 共享包的 ProfilePublicJwk 是精简结构；Node 的 JsonWebKey 需要索引签名，这里做边界转换。
  return createPublicKey({ key: jwk as unknown as JsonWebKey, format: 'jwk' })
}

/**
 * 只接受 P-256 公钥 JWK（kty/crv/x/y），拒绝携带私钥分量 d 的输入。
 * 这里同时用 Node crypto 实际解析一次，确保坐标能构成有效公钥。
 */
export function normalizePublicJwk(input: unknown): ProfilePublicJwk {
  if (!isRecord(input)) {
    throw new ProfileRequestError(400, 'INVALID_PUBLIC_KEY', '公钥格式无效')
  }
  if ('d' in input) {
    throw new ProfileRequestError(400, 'INVALID_PUBLIC_KEY', '只接受公开密钥，不能上传私钥分量')
  }
  const { kty, crv, x, y } = input
  if (
    kty !== 'EC' ||
    crv !== 'P-256' ||
    typeof x !== 'string' ||
    typeof y !== 'string' ||
    !P256_COORDINATE.test(x) ||
    !P256_COORDINATE.test(y)
  ) {
    throw new ProfileRequestError(400, 'INVALID_PUBLIC_KEY', '仅支持 P-256 公钥 JWK')
  }
  const jwk: ProfilePublicJwk = { kty: 'EC', crv: 'P-256', x, y }
  try {
    const key = publicKeyObject(jwk)
    if (key.asymmetricKeyType !== 'ec') throw new Error('unexpected key type')
  } catch {
    throw new ProfileRequestError(400, 'INVALID_PUBLIC_KEY', '公钥无法解析为有效的 P-256 密钥')
  }
  return jwk
}

function readOptionalText(
  input: Record<string, unknown>,
  field: 'school' | 'major' | 'grade' | 'bio',
  label: string
): string {
  const value = input[field]
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') {
    throw new ProfileRequestError(400, 'INVALID_PROFILE', `${label}必须是文本`)
  }
  const text = value.trim()
  if (text.length > PROFILE_FIELD_LIMITS[field]) {
    throw new ProfileRequestError(
      400,
      'PROFILE_TOO_LONG',
      `${label}不能超过 ${PROFILE_FIELD_LIMITS[field]} 个字符`
    )
  }
  return text
}

/**
 * 校验并规范化资料载荷。可选字段缺失/为 null 时归一为空字符串；所有文本先 trim。
 * 客户端必须对同样的规范化结果签名，否则验签会失败。
 */
export function normalizeProfilePayload(input: unknown): ProfilePayload {
  if (!isRecord(input)) {
    throw new ProfileRequestError(400, 'INVALID_PROFILE', '资料格式无效')
  }
  const code = typeof input.code === 'string' ? input.code.trim() : ''
  if (!IDENTITY_CODE_PATTERN.test(code)) {
    throw new ProfileRequestError(400, 'INVALID_PROFILE_CODE', '身份特征码格式无效')
  }
  if (typeof input.displayName !== 'string') {
    throw new ProfileRequestError(400, 'INVALID_PROFILE', '昵称不能为空')
  }
  const displayName = input.displayName.trim()
  if (!displayName) {
    throw new ProfileRequestError(400, 'INVALID_PROFILE', '昵称不能为空')
  }
  if (displayName.length > PROFILE_FIELD_LIMITS.displayName) {
    throw new ProfileRequestError(
      400,
      'PROFILE_TOO_LONG',
      `昵称不能超过 ${PROFILE_FIELD_LIMITS.displayName} 个字符`
    )
  }
  const school = readOptionalText(input, 'school', '学院')
  const major = readOptionalText(input, 'major', '专业')
  const grade = readOptionalText(input, 'grade', '年级')
  const bio = readOptionalText(input, 'bio', '简介')
  const mode = input.mode
  if (mode !== 'public' && mode !== 'anonymous') {
    throw new ProfileRequestError(400, 'INVALID_PROFILE_MODE', '资料模式只能是 public 或 anonymous')
  }
  return { code, displayName, school, major, grade, bio, mode }
}

/**
 * 身份特征码 = SHA-256(公钥 SPKI DER) 的前 12 位十六进制（48 bit）。
 * 客户端由 Web Crypto 导出的 SPKI 计算同一数值；与昵称等可编辑资料完全无关。
 */
export function deriveIdentityCode(jwk: ProfilePublicJwk): string {
  let spki: Buffer
  try {
    spki = publicKeyObject(jwk).export({ type: 'spki', format: 'der' }) as Buffer
  } catch {
    throw new ProfileRequestError(400, 'INVALID_PUBLIC_KEY', '无法从公钥导出 SPKI')
  }
  return formatIdentityCode(createHash('sha256').update(spki).digest('hex'))
}

/**
 * 使用公钥验证资料签名。
 * 浏览器 crypto.subtle.sign('ECDSA') 产出 r||s 原始签名，而 Node 的 crypto.verify
 * 默认把 ECDSA 签名当作 DER 解析，因此必须显式指定 dsaEncoding: 'ieee-p1363'。
 */
export function verifyProfileSignature(
  jwk: ProfilePublicJwk,
  profile: ProfilePayload,
  signature: unknown
): boolean {
  if (
    typeof signature !== 'string' ||
    signature.length === 0 ||
    signature.length > 256 ||
    !BASE64URL.test(signature)
  ) {
    return false
  }
  const raw = Buffer.from(signature, 'base64url')
  if (raw.length !== ECDSA_RAW_SIGNATURE_BYTES) return false
  try {
    return verifySignature(
      'sha256',
      Buffer.from(profileSigningPayload(profile), 'utf8'),
      { key: publicKeyObject(jwk), dsaEncoding: 'ieee-p1363' },
      raw
    )
  } catch {
    return false
  }
}

/**
 * 注册/更新资料的完整流程：
 * 1. anonId 必须是服务端已创建的匿名身份；
 * 2. 规范化公钥与资料，由公钥重算身份码并校验与资料中的 code 一致；
 * 3. 用公钥验证 ECDSA P-256 / SHA-256 签名（签名覆盖域前缀 + 规范化 JSON，含 mode）；
 * 4. 已绑定的 anonId 不允许更换公钥/身份码；已被占用的身份码不允许其他 anonId 使用；
 * 5. 保存并返回公开资料视图。
 *
 * 资料注册只要求签名与 anonId（不要求 x-anon-token）；公开资料模式下的
 * 发帖/评论写操作必须额外携带匹配的 x-anon-token（见 routes/wall.ts）。
 */
export function registerProfile(input: unknown): PublicProfile {
  const body = isRecord(input) ? input : {}
  const anonId = typeof body.anonId === 'string' ? body.anonId.trim() : ''
  if (!anonId || !getUser(anonId)) {
    throw new ProfileRequestError(401, 'NOT_AUTHENTICATED', '请先创建匿名身份')
  }

  const publicKey = normalizePublicJwk(body.publicKey)
  const profile = normalizeProfilePayload(body.profile)
  const signature = typeof body.signature === 'string' ? body.signature.trim() : ''
  if (!signature) {
    throw new ProfileRequestError(401, 'INVALID_SIGNATURE', '缺少资料签名')
  }

  const expectedCode = deriveIdentityCode(publicKey)
  if (expectedCode !== profile.code) {
    throw new ProfileRequestError(400, 'PROFILE_CODE_MISMATCH', '身份特征码与公钥不匹配')
  }
  if (!verifyProfileSignature(publicKey, profile, signature)) {
    throw new ProfileRequestError(401, 'INVALID_SIGNATURE', '资料签名校验失败')
  }

  const existing = getProfile(anonId)
  if (
    existing &&
    (existing.code !== profile.code ||
      existing.publicKey.x !== publicKey.x ||
      existing.publicKey.y !== publicKey.y)
  ) {
    throw new ProfileRequestError(
      409,
      'PROFILE_KEY_MISMATCH',
      '该匿名身份已绑定其他密钥，不能更换身份特征码'
    )
  }
  const codeOwner = getProfileByCode(profile.code)
  if (codeOwner && codeOwner.anonId !== anonId) {
    throw new ProfileRequestError(409, 'PROFILE_CODE_TAKEN', '该身份特征码已被其他匿名身份使用')
  }

  const record: StoredProfile = {
    anonId,
    ...profile,
    publicKey,
    signature,
    updatedAt: new Date().toISOString()
  }
  saveProfile(record)
  return toPublicProfile(record)
}
