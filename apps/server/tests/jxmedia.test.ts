import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchJxMediaActivities, mapJxMediaRows, resetJxMediaCache, type JxMediaRow } from '../src/activities/jxmedia'
import { resolveActivitySource } from '../src/activities/rss'

const rows = JSON.parse(
  readFileSync(new URL('./fixtures/jxmedia_sample.json', import.meta.url), 'utf8')
) as JxMediaRow[]

afterEach(() => {
  resetJxMediaCache()
  vi.unstubAllGlobals()
})

describe('jxmedia mapping', () => {
  it('maps public activity fields and keeps Beijing time', () => {
    const items = mapJxMediaRows(rows, '2026-12-31T00:00:00.000Z')
    expect(items).toHaveLength(2)
    const [first] = items
    expect(first.id).toBe('2138213480747618305')
    expect(first.title).toBe('2026年文学院12月寝室安全文明宣传活动')
    expect(first.startTime).toBe('2026-12-31T17:58:41+08:00')
    expect(first.location).toBe('文学院全体学生寝室')
    expect(first.categories).toEqual(['志愿公益类'])
    expect(first.sourceUrl).toContain('eventDetails?activityId=2138213480747618305')
    expect(first.publishedAt).toBe('2026-12-30T10:55:30.000Z')
    expect(first.contentHash).toHaveLength(64)
    expect(first.fetchedAt).toBe('2026-12-31T00:00:00.000Z')
  })

  it('never exposes student identifiers or phone numbers', () => {
    const items = mapJxMediaRows(rows, '2026-12-31T00:00:00.000Z')
    const serialized = JSON.stringify(items)
    expect(serialized).not.toContain('studentName')
    expect(serialized).not.toContain('studentPhone')
    expect(serialized).not.toContain('studentId')
    expect(serialized).not.toContain('测试学生')
    expect(serialized).not.toContain('1380000000')
  })

  it('deduplicates same activity id', () => {
    const items = mapJxMediaRows([...rows, rows[0]], '2026-12-31T00:00:00.000Z')
    expect(items).toHaveLength(2)
  })
})

describe('jxmedia request', () => {
  it('sends encrypted params and auth headers, then maps a plain response', async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      expect(url).toContain('/activity/activityInfo/listByMobile?params=')
      expect(url).not.toContain('test-token')
      expect(init?.headers).toMatchObject({ Authorization: 'Bearer test-token' })
      const headers = init?.headers as Record<string, string>
      expect(headers['encrypt-flag']).toBeTruthy()
      expect(headers.Signature).toBeTruthy()
      return new Response(JSON.stringify({ total: 1, rows: [rows[0]] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    })
    const result = await fetchJxMediaActivities({
      token: 'test-token',
      schoolId: '10414',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => 1000,
      ttlMs: 60_000
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(result.items).toHaveLength(1)
    expect(result.stale).toBe(false)
  })

  it('rejects without login configuration', async () => {
    await expect(
      fetchJxMediaActivities({ token: '', schoolId: '', fetchImpl: vi.fn() as unknown as typeof fetch })
    ).rejects.toThrow('JXMEDIA_NOT_CONFIGURED')
  })
})

describe('activity source resolution', () => {
  it('uses jxmedia in auto mode only when credentials are present', () => {
    expect(resolveActivitySource({} as NodeJS.ProcessEnv)).toBe('rss')
    expect(
      resolveActivitySource({
        JXMEDIA_TOKEN: 'test-token',
        JXMEDIA_SCHOOL_ID: '10414'
      } as NodeJS.ProcessEnv)
    ).toBe('jxmedia')
  })

  it('honors explicit rss / jxmedia and auto', () => {
    expect(resolveActivitySource({} as NodeJS.ProcessEnv, 'rss')).toBe('rss')
    expect(resolveActivitySource({} as NodeJS.ProcessEnv, 'jxmedia')).toBe('jxmedia')
    expect(resolveActivitySource({} as NodeJS.ProcessEnv, 'auto')).toBe('rss')
    expect(
      resolveActivitySource(
        { JXMEDIA_TOKEN: 'test-token', JXMEDIA_SCHOOL_ID: '10414' } as NodeJS.ProcessEnv,
        'auto'
      )
    ).toBe('jxmedia')
  })
})
