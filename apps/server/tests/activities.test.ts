import { readFileSync } from 'node:fs'
import { describe, expect, it, afterEach, vi } from 'vitest'
import { buildApp } from '../src/app'
import { fetchActivities, parseRss, resetActivitiesCache } from '../src/activities/rss'

const fixture = readFileSync(new URL('./fixtures/rss_sample.xml', import.meta.url), 'utf8')

afterEach(() => {
  resetActivitiesCache()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('RSS activity parser', () => {
  it('parses the trimmed RSS fixture', () => {
    const items = parseRss(fixture, '2026-12-10T00:00:00.000Z')
    expect(items.length).toBe(12)
    const first = items[0]
    expect(first.title).toContain('玩转AI课堂')
    expect(first.categories).toContain('人工智能学院')
    expect(first.sourceUrl).toContain('publish.betterjxnu.cn')
    expect(first.startTime).toBe('2026-10-27T14:30:00+08:00')
    expect(first.location).toContain('W7203')
    expect(first.attachments.length).toBeGreaterThan(0)
    expect(first.contentHash).toHaveLength(64)
  })

  it('deduplicates repeated source urls', () => {
    const one = fixture.replace('</channel>', '</channel>')
    const items = parseRss(one)
    expect(new Set(items.map((i) => i.sourceUrl)).size).toBe(items.length)
  })
})

describe('fetchActivities', () => {
  it('returns parsed items and marks stale on fallback', async () => {
    resetActivitiesCache()
    const ok = vi.fn(async () => new Response(fixture, { status: 200 }))
    const first = await fetchActivities({ fetchImpl: ok, now: () => 1000, url: 'https://example.test/rss' })
    expect(first.stale).toBe(false)
    expect(first.items.length).toBe(12)

    const fail = vi.fn(async () => {
      throw new Error('network down')
    })
    const second = await fetchActivities({ fetchImpl: fail, now: () => 2_000, ttlMs: 1, url: 'https://example.test/rss' })
    expect(second.stale).toBe(true)
    expect(second.items.length).toBe(12)
  })

  it('throws when the source fails and there is no cache', async () => {
    resetActivitiesCache()
    const fail = vi.fn(async () => {
      throw new Error('network down')
    })
    await expect(
      fetchActivities({ fetchImpl: fail, now: () => 1000, url: 'https://example.test/rss' })
    ).rejects.toThrow('二课数据源')
  })

  it('falls back to RSS when jxmedia is configured but unavailable', async () => {
    resetActivitiesCache()
    vi.stubEnv('ACTIVITIES_SOURCE', 'jxmedia')
    vi.stubEnv('JXMEDIA_TOKEN', 'test-token')
    vi.stubEnv('JXMEDIA_SCHOOL_ID', '10414')
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      if (String(input).includes('jxmediacenter')) throw new Error('jxmedia down')
      return new Response(fixture, { status: 200 })
    })
    const result = await fetchActivities({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => 1000,
      url: 'https://example.test/rss'
    })
    expect(result.items).toHaveLength(12)
    expect(fetchImpl).toHaveBeenCalled()
  })
})

describe('activity routes', () => {
  it('serves search results and a summary', async () => {
    resetActivitiesCache()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(fixture, { status: 200 }))
    )
    const app = buildApp()

    const list = await app.inject({ method: 'GET', url: '/api/v1/activities?q=AI' })
    expect(list.statusCode).toBe(200)
    const payload = list.json() as { total: number; items: Array<{ title: string }> }
    expect(payload.total).toBeGreaterThan(0)
    expect(payload.items.every((i) => i.title.includes('AI') || i.title.includes('人工智能'))).toBe(true)

    const summary = await app.inject({
      method: 'POST',
      url: '/api/v1/activities/summaries',
      payload: {
        title: '“阳光”成长训练营“玩转AI课堂”',
        meta: '10 月 27 日 · 1 学时',
        points: ['认识了 AI 工具与智能体搭建', '完成了一次课堂练习'],
        style: '正式',
        target: 500
      }
    })
    expect(summary.statusCode).toBe(200)
    const body = summary.json() as { summary: string; source: string }
    expect(body.source).toBe('template')
    expect(body.summary.length).toBeGreaterThan(100)
    await app.close()
  })
})
