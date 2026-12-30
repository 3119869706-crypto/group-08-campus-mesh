import {
  constants,
  createCipheriv,
  createDecipheriv,
  createHash,
  createPublicKey,
  publicEncrypt,
  randomBytes
} from 'node:crypto'
import type { ActivityItem, ActivityListResponse } from '@campusmesh/shared'

/**
 * 赣青二课 H5 接口适配器（可选数据源）。
 *
 * 该接口不是公开文档 API：请求参数需 AES-ECB 加密，并带 RSA 的 encrypt-flag / Signature；
 * 登录 token 只从环境变量读取，不能写进仓库。响应中的学生姓名、手机号、studentId 等
 * 个人字段一律不进入 ActivityItem。
 */
const BASE_URL = 'https://gqhw.jxmediacenter.com/prod-api'
const ENDPOINT = '/activity/activityInfo/listByMobile'
const RSA_PUBLIC_KEY =
  'MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCmPffUpxZgfuSjYy3McBNyKmY9aRTY99hzRhiWqAU5Lj/bYYGnflwODnw7wkde4ypbq/2bXw2/BafmT4cMKvKyoMhezKVd5friYRQVv1d+JIBos649uuKiZEeu+RVfQwV9i7HfzJngMv2fE9TlvfvvNBpQzxyqZmMgGT0Zl319ZwIDAQAB'
const RSA_KEY = createPublicKey({ key: Buffer.from(RSA_PUBLIC_KEY, 'base64'), format: 'der', type: 'spki' })
const RSA_PADDING = constants.RSA_PKCS1_PADDING
const CACHE_TTL_MS = 6 * 60 * 60 * 1000
const TIMEOUT_MS = 12_000
const PAGE_SIZE = 50
const ALPHANUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const UUID_OR_ID = 'https://gqhw.jxmediacenter.com/#/pages/home/recommendation/eventDetails?activityId='

export interface JxMediaRow {
  activityId?: string | number
  activityName?: string
  maintainerName?: string
  activityClassifyName?: string
  activityStartTime?: string
  activityEndTime?: string
  activityLocation?: string
  activityMsg?: string
  content?: string
  registerStartTime?: string
  registerEndTime?: string
  createTime?: string
  publishedAt?: string
  activityDegree?: string | number
  processName?: string
  [key: string]: unknown
}

interface JxMediaPage {
  total?: number
  rows?: JxMediaRow[]
}

export interface JxMediaOptions {
  token?: string
  schoolId?: string
  fetchImpl?: typeof fetch
  now?: () => number
  ttlMs?: number
  timeoutMs?: number
  pageSize?: number
  maxItems?: number
}

interface CacheEntry {
  items: ActivityItem[]
  fetchedAt: number
}

let cache: CacheEntry | null = null

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function md5(value: string): string {
  return createHash('md5').update(value).digest('hex')
}

function toIso(value: unknown): string | undefined {
  const s = text(value)
  if (!s) return undefined
  // API 返回 "YYYY-MM-DD HH:mm:ss"（北京时间）；保留 +08:00 便于前端截取日期。
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return `${s.replace(' ', 'T')}+08:00`
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T00:00:00+08:00`
  return s
}

function isoOrNow(value: unknown, now: string): string {
  const iso = toIso(value)
  if (!iso) return now
  return Number.isNaN(Date.parse(iso)) ? now : new Date(iso).toISOString()
}

function aesEncrypt(value: string, key: string): string {
  const cipher = createCipheriv('aes-256-ecb', Buffer.from(key, 'utf8'), null)
  cipher.setAutoPadding(true)
  return Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]).toString('base64')
}

function aesDecrypt(value: string, key: string): string {
  const decipher = createDecipheriv('aes-256-ecb', Buffer.from(key, 'utf8'), null)
  decipher.setAutoPadding(true)
  return Buffer.concat([decipher.update(Buffer.from(value, 'base64')), decipher.final()]).toString('utf8')
}

function rsaEncrypt(value: string): string {
  return publicEncrypt({ key: RSA_KEY, padding: RSA_PADDING }, Buffer.from(value, 'utf8')).toString('base64')
}

function randomAesKey(): string {
  // 32 个字母数字字符 -> AES-256 key；与 H5 端 generateAesKey 的长度一致。
  const bytes = randomBytes(32)
  let key = ''
  for (let i = 0; i < 32; i += 1) key += ALPHANUM[bytes[i] % ALPHANUM.length]
  return key
}

function escapeQuery(value: string): string {
  return encodeURIComponent(value)
}

function buildQuery(plain: string): { encrypted: string; signature: string; key: string; timestamp: number } {
  const key = randomAesKey()
  const encrypted = aesEncrypt(plain, key).replaceAll('+', '%2B')
  const timestamp = Date.now()
  const decoded = decodeURIComponent(encrypted)
  const digest = md5(escapeQuery(`params=${decoded}`))
  const signature = rsaEncrypt(`${digest}|${timestamp}`)
  return { encrypted, signature, key, timestamp }
}

/**
 * 只映射活动公开字段；studentName / studentPhone / studentId 等字段不读取、不输出。
 */
export function mapJxMediaRows(rows: JxMediaRow[], fetchedAt: string): ActivityItem[] {
  const seen = new Set<string>()
  const items: ActivityItem[] = []
  for (const row of rows) {
    const title = text(row.activityName)
    if (!title) continue
    const id = text(row.activityId)
    if (!id) continue
    const startTime = toIso(row.activityStartTime)
    const description =
      text(row.activityMsg) ||
      text(row.content) ||
      [text(row.activityClassifyName), text(row.maintainerName)].filter(Boolean).join(' · ') ||
      '二课活动'
    const categories = [text(row.activityClassifyName)].filter(Boolean)
    const sourceUrl = `${UUID_OR_ID}${encodeURIComponent(id)}`
    const publishedAt = isoOrNow(
      row.publishedAt ?? row.createTime ?? row.registerStartTime ?? row.activityStartTime,
      fetchedAt
    )
    const contentHash = sha256(`${title.replace(/\s+/g, '').toLowerCase()}|${startTime ?? ''}`)
    if (seen.has(id) || seen.has(contentHash)) continue
    seen.add(id)
    seen.add(contentHash)
    items.push({
      id,
      title,
      description,
      startTime,
      endTime: toIso(row.activityEndTime),
      location: text(row.activityLocation) || undefined,
      sourceUrl,
      categories: categories.length ? categories : ['二课活动'],
      attachments: [],
      publishedAt,
      fetchedAt,
      contentHash
    })
  }
  return items
}

async function fetchPage(
  page: number,
  pageSize: number,
  token: string,
  schoolId: string,
  options: JxMediaOptions
): Promise<JxMediaPage> {
  const params: Record<string, string> = {
    schoolId,
    pageSize: String(pageSize),
    pageNum: String(page),
    activityStartTime: '',
    activityEndTime: '',
    activityName: '',
    activityClassifyId: '',
    signUpType: ''
  }
  const plain = Object.entries(params)
    .map(([key, value]) => `${key}=${escapeQuery(value)}`)
    .join('&')
  const signed = buildQuery(plain)
  const fetchImpl = options.fetchImpl ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? TIMEOUT_MS)
  try {
    const response = await fetchImpl(`${BASE_URL}${ENDPOINT}?params=${signed.encrypted}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'encrypt-flag': rsaEncrypt(Buffer.from(signed.key, 'utf8').toString('base64')),
        Signature: signed.signature,
        Accept: 'application/json',
        'User-Agent': 'CampusMeshBot/0.1 (+https://github.com/3119869706-crypto/group-08-campus-mesh)'
      },
      signal: controller.signal
    })
    if (!response.ok) throw new Error(`JXMEDIA HTTP ${response.status}`)
    const raw = await response.text()
    const responseEncrypted = response.headers.get('encrypt-response')?.toLowerCase() === 'true'
    const jsonText = responseEncrypted ? aesDecrypt(raw, signed.key) : raw
    const data = JSON.parse(jsonText) as JxMediaPage & { code?: number; msg?: string }
    if (data.code !== undefined && data.code !== 200) {
      throw new Error(`JXMEDIA API code ${data.code}`)
    }
    return data
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchJxMediaActivities(options: JxMediaOptions = {}): Promise<ActivityListResponse> {
  const token = (options.token ?? process.env.JXMEDIA_TOKEN ?? '').trim()
  const schoolId = (options.schoolId ?? process.env.JXMEDIA_SCHOOL_ID ?? '').trim()
  if (!token || !schoolId) throw new Error('JXMEDIA_NOT_CONFIGURED')

  const now = options.now ?? (() => Date.now())
  const current = now()
  const ttl = options.ttlMs ?? CACHE_TTL_MS
  if (cache && current - cache.fetchedAt < ttl) {
    return {
      items: cache.items,
      total: cache.items.length,
      stale: false,
      fetchedAt: new Date(cache.fetchedAt).toISOString()
    }
  }

  const pageSize = options.pageSize ?? PAGE_SIZE
  const maxItems = options.maxItems ?? 500
  const allRows: JxMediaRow[] = []
  try {
    let total = 0
    let page = 1
    while (allRows.length < maxItems) {
      const data = await fetchPage(page, pageSize, token, schoolId, options)
      const rows = Array.isArray(data.rows) ? data.rows : []
      total = Number(data.total ?? 0)
      allRows.push(...rows)
      if (!rows.length || allRows.length >= total) break
      page += 1
      if (page > 20) break
    }
    const items = mapJxMediaRows(allRows, new Date(current).toISOString())
    if (!items.length) throw new Error('JXMEDIA_EMPTY')
    cache = { items, fetchedAt: current }
    return { items, total: Math.max(total, items.length), stale: false, fetchedAt: new Date(current).toISOString() }
  } catch (error) {
    if (cache) {
      return {
        items: cache.items,
        total: cache.items.length,
        stale: true,
        fetchedAt: new Date(cache.fetchedAt).toISOString()
      }
    }
    throw error
  }
}

export function resetJxMediaCache(): void {
  cache = null
}
