import {
  IDENTITY_CODE_PATTERN,
  type ProfileMode,
  type ProfilePublicJwk,
  type PublicProfile
} from '@campusmesh/shared'

/** 匿名身份（校园墙/资料共用）。沿用旧 key，令牌单独存一个 key。 */
export const ANON_ID_KEY = 'campusmesh_anon_id'
export const ANON_TOKEN_KEY = 'campusmesh_anon_token'

/** 个人资料本机记录：公开 JWK、身份码、最近一次服务器验证过的资料与签名。 */
export const PROFILE_RECORD_KEY = 'campusmesh_profile_v1'

const P256_COORDINATE = /^[A-Za-z0-9_-]{43}$/

export interface WallIdentity {
  anonId: string
  token: string
}

/**
 * 本机资料记录。
 * - 首次生成密钥后即写入 anonId/publicKey/code（公开 JWK 持久化在 localStorage），
 *   此时还没有签名、字段为空。
 * - 每次保存成功后写入服务器返回的资料、签名与 updatedAt，供刷新后回填与本地复验。
 */
export interface LocalProfileRecord {
  anonId: string
  publicKey: ProfilePublicJwk
  code: string
  displayName: string
  school: string
  major: string
  grade: string
  bio: string
  mode: ProfileMode
  signature?: string
  updatedAt?: string
}

function defaultStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 读取匿名身份。anonId 与 token 必须同时存在；只有旧版 anonId（没有 token）时返回 null，
 * 调用方（useWallIdentity）会申请一个带令牌的新身份。旧令牌无法找回，因此无法用旧 anonId
 * 通过公开资料写入校验。
 */
export function loadWallIdentity(store: Storage | null = defaultStorage()): WallIdentity | null {
  if (!store) return null
  try {
    const anonId = store.getItem(ANON_ID_KEY)
    const token = store.getItem(ANON_TOKEN_KEY)
    if (!anonId || !token) return null
    return { anonId, token }
  } catch {
    return null
  }
}

export function saveWallIdentity(
  identity: WallIdentity,
  store: Storage | null = defaultStorage()
): boolean {
  if (!store) return false
  try {
    store.setItem(ANON_ID_KEY, identity.anonId)
    store.setItem(ANON_TOKEN_KEY, identity.token)
    return true
  } catch {
    console.warn('匿名身份未能写入本地存储，刷新后可能丢失')
    return false
  }
}

export function clearWallIdentity(store: Storage | null = defaultStorage()): void {
  if (!store) return
  try {
    store.removeItem(ANON_ID_KEY)
    store.removeItem(ANON_TOKEN_KEY)
  } catch {
    // 清理失败不阻断页面；下次 ensureIdentity 会创建新身份。
  }
}

/** API 请求头 x-anon-token 的值；没有令牌时返回空字符串。 */
export function loadAnonToken(store: Storage | null = defaultStorage()): string {
  if (!store) return ''
  try {
    return store.getItem(ANON_TOKEN_KEY) ?? ''
  } catch {
    return ''
  }
}

export function toLocalProfileRecord(
  profile: PublicProfile,
  signature: string
): LocalProfileRecord {
  return {
    anonId: profile.anonId,
    publicKey: profile.publicKey,
    code: profile.code,
    displayName: profile.displayName,
    school: profile.school,
    major: profile.major,
    grade: profile.grade,
    bio: profile.bio,
    mode: profile.mode,
    signature,
    updatedAt: profile.updatedAt
  }
}

export function loadProfileRecord(
  store: Storage | null = defaultStorage()
): LocalProfileRecord | null {
  if (!store) return null
  try {
    const raw = store.getItem(PROFILE_RECORD_KEY)
    if (!raw) return null
    const data: unknown = JSON.parse(raw)
    if (!isRecord(data)) return null
    const publicKey = data.publicKey
    if (
      typeof data.anonId !== 'string' ||
      typeof data.code !== 'string' ||
      !IDENTITY_CODE_PATTERN.test(data.code) ||
      !isRecord(publicKey) ||
      publicKey.kty !== 'EC' ||
      publicKey.crv !== 'P-256' ||
      typeof publicKey.x !== 'string' ||
      typeof publicKey.y !== 'string' ||
      !P256_COORDINATE.test(publicKey.x) ||
      !P256_COORDINATE.test(publicKey.y) ||
      typeof data.displayName !== 'string' ||
      typeof data.school !== 'string' ||
      typeof data.major !== 'string' ||
      typeof data.grade !== 'string' ||
      typeof data.bio !== 'string' ||
      (data.mode !== 'public' && data.mode !== 'anonymous') ||
      (data.signature !== undefined && typeof data.signature !== 'string') ||
      (data.updatedAt !== undefined && typeof data.updatedAt !== 'string')
    ) {
      return null
    }
    return {
      anonId: data.anonId,
      publicKey: { kty: 'EC', crv: 'P-256', x: publicKey.x, y: publicKey.y },
      code: data.code,
      displayName: data.displayName,
      school: data.school,
      major: data.major,
      grade: data.grade,
      bio: data.bio,
      mode: data.mode,
      ...(data.signature ? { signature: data.signature } : {}),
      ...(data.updatedAt ? { updatedAt: data.updatedAt } : {})
    }
  } catch {
    return null
  }
}

export function saveProfileRecord(
  record: LocalProfileRecord,
  store: Storage | null = defaultStorage()
): boolean {
  if (!store) return false
  try {
    store.setItem(PROFILE_RECORD_KEY, JSON.stringify(record))
    return true
  } catch {
    console.warn('个人资料未能写入本地存储，刷新后可能无法回填')
    return false
  }
}

export function clearProfileRecord(store: Storage | null = defaultStorage()): void {
  if (!store) return
  try {
    store.removeItem(PROFILE_RECORD_KEY)
  } catch {
    // 忽略清理失败
  }
}
