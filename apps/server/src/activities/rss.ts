import { createHash } from 'node:crypto'
import { XMLParser } from 'fast-xml-parser'
import type { ActivityItem, ActivityListResponse } from '@campusmesh/shared'
import { fetchJxMediaActivities, resetJxMediaCache, type JxMediaOptions } from './jxmedia'

const DEFAULT_URL = process.env.ACTIVITIES_RSS_URL ?? 'https://jxnu-publish.asia/rss.xml'
const CACHE_TTL_MS = 6 * 60 * 60 * 1000
const FETCH_TIMEOUT_MS = 8000

export class ActivitiesUnavailableError extends Error {
  constructor() {
    super('二课数据源暂不可用')
    this.name = 'ActivitiesUnavailableError'
  }
}

interface CacheEntry {
  items: ActivityItem[]
  fetchedAt: number
}

let cache: CacheEntry | null = null

function text(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map(text).join(' ')
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>
    return text(obj['#cdata'] ?? obj['#text'] ?? '')
  }
  return ''
}

function stripHtml(value: string): string {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function extractStart(title: string, description: string, publishedAt: string): string | undefined {
  const year = /^\d{4}/.test(publishedAt) ? Number(publishedAt.slice(0, 4)) : new Date().getFullYear()
  const sources = [title, description]
  let dateOnly: string | undefined
  for (const source of sources) {
    const re = /(\d{1,2})月(\d{1,2})日(?:\s*(\d{1,2})[:：](\d{2}))?/g
    let match: RegExpExecArray | null
    while ((match = re.exec(source)) !== null) {
      const prefix = source.slice(Math.max(0, match.index - 8), match.index)
      if (/截止|截至|前|补充|更新/.test(prefix)) continue
      const month = String(Number(match[1])).padStart(2, '0')
      const day = String(Number(match[2])).padStart(2, '0')
      const hour = match[3] ? String(Number(match[3])).padStart(2, '0') : '00'
      const minute = match[4] ?? '00'
      const value = `${year}-${month}-${day}T${hour}:${minute}:00+08:00`
      if (match[3]) return value
      dateOnly ??= value
    }
  }
  return dateOnly
}

function extractLocation(title: string, description: string): string | undefined {
  const parens = [...title.matchAll(/[（(]([^）)]{2,40})[）)]/g)].map((m) => m[1].trim())
  const hit = parens.find((p) => /楼|馆|场|教室|报告厅|W\d{2,}/.test(p))
  if (hit) return hit
  const match = description.match(/地点[:：]\s*([^，。；\n]{2,30})/)
  return match?.[1]?.trim()
}

function extractCredits(description: string): number | undefined {
  const match = description.match(/(\d+(?:\.\d+)?)\s*(?:个)?(?:学时|学分|绩点)/)
  return match ? Number(match[1]) : undefined
}

function toItem(raw: Record<string, unknown>, fetchedAt: string): ActivityItem | null {
  const title = text(raw.title).trim()
  if (!title) return null
  const description = stripHtml(text(raw.description))
  const link = text(raw.link).trim()
  const guid = text(raw.guid).trim()
  const pubDate = text(raw.pubDate).trim()
  const publishedAt = pubDate ? new Date(pubDate) : new Date()
  const sourceUrl = link || guid
  if (!sourceUrl) return null

  const categoriesRaw = raw.category
  const categories = (Array.isArray(categoriesRaw) ? categoriesRaw : [categoriesRaw])
    .map((c) => text(c).trim())
    .filter(Boolean)

  const enclosuresRaw = raw.enclosure
  const enclosures = (Array.isArray(enclosuresRaw) ? enclosuresRaw : [enclosuresRaw])
    .filter(Boolean)
    .map((e) => (e as Record<string, unknown>)['@_url'])
    .map((u) => text(u).trim())
    .filter(Boolean)

  const startTime = extractStart(title, description, publishedAt.toISOString())
  const contentHash = sha256(`${title.replace(/\s+/g, '').toLowerCase()}|${startTime ?? ''}`)

  return {
    id: guid || sha256(sourceUrl).slice(0, 16),
    title,
    description,
    startTime,
    location: extractLocation(title, description),
    credits: extractCredits(description),
    sourceUrl,
    categories,
    attachments: enclosures,
    publishedAt: publishedAt.toISOString(),
    fetchedAt,
    contentHash
  }
}

export function parseRss(xml: string, fetchedAt = new Date().toISOString()): ActivityItem[] {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    textNodeName: '#text',
    cdataPropName: '#cdata',
    processEntities: true,
    trimValues: true
  })
  const doc = parser.parse(xml) as Record<string, unknown>
  const channel = (doc.rss as Record<string, unknown> | undefined)?.channel as
    | Record<string, unknown>
    | undefined
  const rawItems = channel?.item
  const items = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : []

  const seen = new Set<string>()
  const result: ActivityItem[] = []
  for (const raw of items as Record<string, unknown>[]) {
    const item = toItem(raw, fetchedAt)
    if (!item) continue
    if (seen.has(item.sourceUrl) || seen.has(item.contentHash)) continue
    seen.add(item.sourceUrl)
    seen.add(item.contentHash)
    result.push(item)
  }
  return result.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
}

export type ActivitySource = 'auto' | 'rss' | 'jxmedia'

export interface FetchActivitiesOptions {
  url?: string
  fetchImpl?: typeof fetch
  now?: () => number
  ttlMs?: number
  timeoutMs?: number
  source?: ActivitySource
  jxmedia?: JxMediaOptions
}

export function resolveActivitySource(
  env: NodeJS.ProcessEnv = process.env,
  explicit?: ActivitySource
): 'rss' | 'jxmedia' {
  const configured = (explicit ?? env.ACTIVITIES_SOURCE ?? 'auto').trim().toLowerCase()
  if (configured === 'rss') return 'rss'
  if (configured === 'jxmedia') return 'jxmedia'
  // auto：配置了登录 token + 学校 ID 时优先真实接口，否则保持 RSS 兼容。
  return env.JXMEDIA_TOKEN?.trim() && env.JXMEDIA_SCHOOL_ID?.trim() ? 'jxmedia' : 'rss'
}

export async function fetchRssActivities(
  options: FetchActivitiesOptions = {}
): Promise<ActivityListResponse> {
  const now = options.now ?? (() => Date.now())
  const ttl = options.ttlMs ?? CACHE_TTL_MS
  const current = now()

  if (cache && current - cache.fetchedAt < ttl) {
    return {
      items: cache.items,
      total: cache.items.length,
      stale: false,
      fetchedAt: new Date(cache.fetchedAt).toISOString()
    }
  }

  const fetchImpl = options.fetchImpl ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? FETCH_TIMEOUT_MS)
  try {
    const res = await fetchImpl(options.url ?? DEFAULT_URL, {
      headers: {
        'User-Agent': 'CampusMeshBot/0.1 (+https://github.com/3119869706-crypto/group-08-campus-mesh)',
        Accept: 'application/rss+xml, application/xml, text/xml'
      },
      signal: controller.signal
    })
    if (!res.ok) throw new Error(`RSS HTTP ${res.status}`)
    const xml = await res.text()
    const fetchedAt = new Date(current).toISOString()
    const items = parseRss(xml, fetchedAt)
    if (items.length === 0) throw new Error('RSS 为空')
    cache = { items, fetchedAt: current }
    return { items, total: items.length, stale: false, fetchedAt }
  } catch (error) {
    if (cache) {
      return {
        items: cache.items,
        total: cache.items.length,
        stale: true,
        fetchedAt: new Date(cache.fetchedAt).toISOString()
      }
    }
    throw new ActivitiesUnavailableError()
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchActivities(
  options: FetchActivitiesOptions = {}
): Promise<ActivityListResponse> {
  const source = resolveActivitySource(process.env, options.source)
  if (source === 'jxmedia') {
    try {
      return await fetchJxMediaActivities({
        token: options.jxmedia?.token,
        schoolId: options.jxmedia?.schoolId,
        fetchImpl: options.jxmedia?.fetchImpl ?? options.fetchImpl,
        now: options.jxmedia?.now ?? options.now,
        ttlMs: options.jxmedia?.ttlMs ?? options.ttlMs,
        timeoutMs: options.jxmedia?.timeoutMs ?? options.timeoutMs,
        pageSize: options.jxmedia?.pageSize,
        maxItems: options.jxmedia?.maxItems
      })
    } catch {
      // 真实接口不可用（token 过期/学校配置缺失/站点改动）时回退到公开 RSS；
      // 不记录 token 或带个人信息的响应。
    }
  }
  return fetchRssActivities(options)
}

export function resetActivitiesCache(): void {
  cache = null
  resetJxMediaCache()
}
