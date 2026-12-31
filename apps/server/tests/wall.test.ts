import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app'
import { resetStore } from '../src/store'

let app: FastifyInstance

beforeEach(async () => {
  resetStore()
  app = buildApp()
  await app.ready()
})

afterEach(async () => {
  await app.close()
})

async function makeIdentity(nickname?: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/anonymous',
    payload: { nickname }
  })
  return res.json().anonId
}

async function makePost(
  anonId: string,
  content = '这是一条正常的测试内容',
  tag = '树洞'
) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/wall/posts',
    payload: { anonId, content, tag }
  })
  return res.json()
}

describe('POST /api/v1/wall/posts', () => {
  it('rejects unauthenticated request', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/wall/posts',
      payload: { content: '你好', tag: '树洞' }
    })
    expect(res.statusCode).toBe(401)
    expect(res.json().code).toBe('NOT_AUTHENTICATED')
  })

  it('rejects empty content', async () => {
    const anonId = await makeIdentity()
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/wall/posts',
      payload: { anonId, content: '   ', tag: '树洞' }
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('CONTENT_EMPTY')
  })

  it('rejects invalid tag', async () => {
    const anonId = await makeIdentity()
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/wall/posts',
      payload: { anonId, content: '正文', tag: '不存在的分类' }
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('INVALID_TAG')
  })

  it('creates a post with correct fields', async () => {
    const anonId = await makeIdentity('小明')
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/wall/posts',
      payload: { anonId, content: '今天图书馆人真多', tag: '树洞', image: 'data:image/png;base64,xxx' }
    })
    expect(res.statusCode).toBe(201)
    const body = res.json()
    expect(body.id).toBeGreaterThan(0)
    expect(body.content).toBe('今天图书馆人真多')
    expect(body.authorName).toBe('小明')
    expect(body.likeCount).toBe(0)
    expect(body.commentCount).toBe(0)
    expect(body.hidden).toBe(false)
    expect(body.image).toBe('data:image/png;base64,xxx')
  })

  it('blocks sensitive content and returns hit positions', async () => {
    const anonId = await makeIdentity()
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/wall/posts',
      payload: { anonId, content: '需要的加微信联系我', tag: '树洞' }
    })
    expect(res.statusCode).toBe(422)
    const body = res.json()
    expect(body.code).toBe('SENSITIVE_BLOCKED')
    expect(body.hits[0].word).toBe('加微信')
    expect(body.hits[0].index).toBe(3)
  })

  it('rejects content longer than 2000 chars', async () => {
    const anonId = await makeIdentity()
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/wall/posts',
      payload: { anonId, content: 'a'.repeat(2001), tag: '树洞' }
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('CONTENT_TOO_LONG')
  })
})

describe('GET /api/v1/wall/posts', () => {
  it('returns an empty paged result initially', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/wall/posts' })
    const body = res.json()
    expect(body.items).toHaveLength(0)
    expect(body.total).toBe(0)
    expect(body.hasMore).toBe(false)
  })

  it('lists newest posts first', async () => {
    const anonId = await makeIdentity()
    await makePost(anonId, '第一条')
    await makePost(anonId, '第二条')
    const res = await app.inject({ method: 'GET', url: '/api/v1/wall/posts' })
    const ids = res.json().items.map((p: { id: number }) => p.id)
    expect(ids[0]).toBeGreaterThan(ids[1])
  })

  it('paginates without duplicate items', async () => {
    const anonId = await makeIdentity()
    for (let i = 0; i < 5; i++) {
      await makePost(anonId, `第${i}条内容`)
    }
    const p1 = await app.inject({ method: 'GET', url: '/api/v1/wall/posts?page=1&pageSize=2' })
    expect(p1.json().hasMore).toBe(true)
    expect(p1.json().items).toHaveLength(2)
    const p2 = await app.inject({ method: 'GET', url: '/api/v1/wall/posts?page=2&pageSize=2' })
    const ids1 = p1.json().items.map((p: { id: number }) => p.id)
    const ids2 = p2.json().items.map((p: { id: number }) => p.id)
    expect(ids1.some((id: number) => ids2.includes(id))).toBe(false)
  })

  it('filters by tag', async () => {
    const anonId = await makeIdentity()
    await makePost(anonId, '树洞内容', '树洞')
    await makePost(anonId, '求助内容', '求助')
    const res = await app.inject({ method: 'GET', url: '/api/v1/wall/posts?tag=求助' })
    expect(res.json().items).toHaveLength(1)
    expect(res.json().items[0].tag).toBe('求助')
  })

  it('supports hot sort', async () => {
    const anonId = await makeIdentity()
    await makePost(anonId, '内容A')
    const res = await app.inject({ method: 'GET', url: '/api/v1/wall/posts?sort=hot' })
    expect(res.statusCode).toBe(200)
    expect(res.json().items).toHaveLength(1)
  })
})

describe('GET /api/v1/wall/posts filters', () => {
  it('searches content, authorName and tag (trimmed, case-insensitive)', async () => {
    const u1 = await makeIdentity('小明')
    const u2 = await makeIdentity('小助手')
    const byContent = await makePost(u1, 'Hello 图书馆', '树洞')
    const byTag = await makePost(u1, '占座现象严重', '求助')
    const byAuthor = await makePost(u2, '无关内容', '其他')

    const qContent = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts?q=${encodeURIComponent('  图书馆  ')}`
    })
    expect(qContent.json().items.map((p: { id: number }) => p.id)).toEqual([byContent.id])

    const qLower = await app.inject({ method: 'GET', url: '/api/v1/wall/posts?q=hello' })
    expect(qLower.json().items.map((p: { id: number }) => p.id)).toEqual([byContent.id])

    const qTag = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts?q=${encodeURIComponent('求助')}`
    })
    expect(qTag.json().items.map((p: { id: number }) => p.id)).toEqual([byTag.id])

    const qAuthor = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts?q=${encodeURIComponent('小助手')}`
    })
    expect(qAuthor.json().items.map((p: { id: number }) => p.id)).toEqual([byAuthor.id])
  })

  it('combines q, tag, authorAnonId and ids with sort and pagination', async () => {
    const u1 = await makeIdentity('小明')
    const u2 = await makeIdentity('小红')
    const keepA = await makePost(u1, '图书馆 安静学习', '树洞')
    await makePost(u1, '图书馆 占座', '求助')
    await makePost(u2, '图书馆 无关作者', '树洞')
    await makePost(u1, '图书馆 不在 ids 内', '树洞')

    const res = await app.inject({
      method: 'GET',
      url:
        `/api/v1/wall/posts?q=${encodeURIComponent('图书馆')}` +
        `&tag=${encodeURIComponent('树洞')}` +
        `&authorAnonId=${u1}` +
        `&ids=${keepA.id},999999` +
        '&sort=hot&page=1&pageSize=10'
    })
    const body = res.json()
    expect(res.statusCode).toBe(200)
    expect(body.items.map((p: { id: number }) => p.id)).toEqual([keepA.id])
    expect(body.total).toBe(1)
  })

  it('rejects q longer than 80 characters', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts?q=${'字'.repeat(81)}`
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('QUERY_TOO_LONG')
  })

  it('filters by authorAnonId', async () => {
    const u1 = await makeIdentity('小明')
    const u2 = await makeIdentity('小红')
    await makePost(u1, '小明的帖子一')
    await makePost(u1, '小明的帖子二')
    await makePost(u2, '小红的帖子')

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts?authorAnonId=${u1}`
    })
    const body = res.json()
    expect(body.items).toHaveLength(2)
    expect(body.items.every((p: { authorAnonId: string }) => p.authorAnonId === u1)).toBe(true)

    const withTag = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts?authorAnonId=${u1}&tag=${encodeURIComponent('求助')}`
    })
    expect(withTag.json().items).toHaveLength(0)
  })

  it('filters by comma-separated ids, dedupes and ignores invalid tokens', async () => {
    const anonId = await makeIdentity()
    const first = await makePost(anonId, '帖子一')
    const second = await makePost(anonId, '帖子二')
    const third = await makePost(anonId, '帖子三')

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts?ids=${first.id},abc,-1,1.5,${third.id},${first.id},999999,`
    })
    const body = res.json()
    expect(res.statusCode).toBe(200)
    expect(body.items.map((p: { id: number }) => p.id)).toEqual([third.id, first.id])
    expect(body.total).toBe(2)
    expect(body.items.some((p: { id: number }) => p.id === second.id)).toBe(false)

    const onlyInvalid = await app.inject({
      method: 'GET',
      url: '/api/v1/wall/posts?ids=abc,-1,1.5'
    })
    expect(onlyInvalid.json().items).toHaveLength(0)
    expect(onlyInvalid.json().total).toBe(0)
  })

  it('rejects more than 100 ids and allows exactly 100', async () => {
    const ids = Array.from({ length: 100 }, (_, i) => i + 1)
    const ok = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts?ids=${ids.join(',')}`
    })
    expect(ok.statusCode).toBe(200)
    expect(ok.json().items).toHaveLength(0)

    const tooMany = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts?ids=${[...ids, 101].join(',')}`
    })
    expect(tooMany.statusCode).toBe(400)
    expect(tooMany.json().code).toBe('TOO_MANY_IDS')
  })

  it('does not expose hidden posts through q, authorAnonId or ids', async () => {
    const author = await makeIdentity('小明')
    const post = await makePost(author, '隐藏帖子的关键词')
    for (let i = 0; i < 3; i++) {
      const reporter = await makeIdentity()
      await app.inject({
        method: 'POST',
        url: `/api/v1/wall/posts/${post.id}/report`,
        payload: { anonId: reporter, reason: '垃圾广告' }
      })
    }

    const byQ = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts?q=${encodeURIComponent('隐藏帖子的关键词')}`
    })
    expect(byQ.json().items).toHaveLength(0)

    const byAuthor = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts?authorAnonId=${author}`
    })
    expect(byAuthor.json().items).toHaveLength(0)

    const byIds = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts?ids=${post.id}`
    })
    expect(byIds.json().items).toHaveLength(0)
  })

  it('sanitizes page and pageSize', async () => {
    const anonId = await makeIdentity()
    for (let i = 0; i < 3; i++) {
      await makePost(anonId, `分页内容${i}`)
    }

    const zero = await app.inject({
      method: 'GET',
      url: '/api/v1/wall/posts?page=0&pageSize=0'
    })
    expect(zero.json()).toMatchObject({ page: 1, pageSize: 1, total: 3, hasMore: true })
    expect(zero.json().items).toHaveLength(1)

    const huge = await app.inject({
      method: 'GET',
      url: '/api/v1/wall/posts?page=abc&pageSize=999'
    })
    expect(huge.json()).toMatchObject({ page: 1, pageSize: 100, total: 3, hasMore: false })
    expect(huge.json().items).toHaveLength(3)

    const fallback = await app.inject({
      method: 'GET',
      url: '/api/v1/wall/posts?page=2&pageSize=bad'
    })
    expect(fallback.json()).toMatchObject({ page: 2, pageSize: 10, total: 3, hasMore: false })
    expect(fallback.json().items).toHaveLength(0)

    const negative = await app.inject({
      method: 'GET',
      url: '/api/v1/wall/posts?page=-5&pageSize=-3'
    })
    expect(negative.json()).toMatchObject({ page: 1, pageSize: 1, total: 3, hasMore: true })
  })

  it('uses the first value for repeated query parameters without error', async () => {
    const anonId = await makeIdentity()
    const post = await makePost(anonId, '重复参数关键词')
    const res = await app.inject({
      method: 'GET',
      url:
        `/api/v1/wall/posts?q=${encodeURIComponent('重复参数关键词')}&q=其他` +
        `&ids=${post.id}&ids=999999`
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().items.map((p: { id: number }) => p.id)).toEqual([post.id])
  })
})

describe('GET /api/v1/wall/posts/:id', () => {
  it('returns a single post', async () => {
    const anonId = await makeIdentity()
    const post = await makePost(anonId, '单帖内容')
    const res = await app.inject({ method: 'GET', url: `/api/v1/wall/posts/${post.id}` })
    expect(res.statusCode).toBe(200)
    expect(res.json().content).toBe('单帖内容')
  })

  it('returns 404 for missing post', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/wall/posts/999' })
    expect(res.statusCode).toBe(404)
  })
})

describe('POST /api/v1/wall/posts/:id/like', () => {
  it('requires authentication', async () => {
    const anonId = await makeIdentity()
    const post = await makePost(anonId)
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/like`,
      payload: {}
    })
    expect(res.statusCode).toBe(401)
  })

  it('likes then unlikes (idempotent toggle)', async () => {
    const anonId = await makeIdentity()
    const post = await makePost(anonId)
    const on = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/like`,
      payload: { anonId }
    })
    expect(on.json()).toMatchObject({ liked: true, likeCount: 1 })
    // 同一用户重复点击 → 取消，而不是再加一次
    const off = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/like`,
      payload: { anonId }
    })
    expect(off.json()).toMatchObject({ liked: false, likeCount: 0 })
  })

  it('counts each user only once', async () => {
    const u1 = await makeIdentity()
    const u2 = await makeIdentity()
    const post = await makePost(u1)
    await app.inject({ method: 'POST', url: `/api/v1/wall/posts/${post.id}/like`, payload: { anonId: u1 } })
    await app.inject({ method: 'POST', url: `/api/v1/wall/posts/${post.id}/like`, payload: { anonId: u2 } })
    const check = await app.inject({ method: 'GET', url: `/api/v1/wall/posts/${post.id}` })
    expect(check.json().likeCount).toBe(2)
  })

  it('returns 404 for missing post', async () => {
    const anonId = await makeIdentity()
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/wall/posts/999/like',
      payload: { anonId }
    })
    expect(res.statusCode).toBe(404)
  })
})

describe('comments', () => {
  it('requires authentication', async () => {
    const anonId = await makeIdentity()
    const post = await makePost(anonId)
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/comments`,
      payload: { content: '评论' }
    })
    expect(res.statusCode).toBe(401)
  })

  it('rejects empty comment', async () => {
    const anonId = await makeIdentity()
    const post = await makePost(anonId)
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/comments`,
      payload: { anonId, content: '' }
    })
    expect(res.statusCode).toBe(400)
  })

  it('accepts 500 chars but rejects 501', async () => {
    const anonId = await makeIdentity()
    const post = await makePost(anonId)
    const ok = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/comments`,
      payload: { anonId, content: '字'.repeat(500) }
    })
    expect(ok.statusCode).toBe(201)
    const bad = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/comments`,
      payload: { anonId, content: '字'.repeat(501) }
    })
    expect(bad.statusCode).toBe(400)
    expect(bad.json().code).toBe('COMMENT_TOO_LONG')
  })

  it('adds a comment and increments count', async () => {
    const anonId = await makeIdentity()
    const post = await makePost(anonId)
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/comments`,
      payload: { anonId, content: '顶一下' }
    })
    expect(res.statusCode).toBe(201)
    const updated = await app.inject({ method: 'GET', url: `/api/v1/wall/posts/${post.id}` })
    expect(updated.json().commentCount).toBe(1)
  })

  it('supports one-level reply', async () => {
    const u1 = await makeIdentity()
    const u2 = await makeIdentity()
    const post = await makePost(u1)
    const first = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/comments`,
      payload: { anonId: u1, content: '一楼' }
    })
    const reply = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/comments`,
      payload: { anonId: u2, content: '回复一楼', parentId: first.json().id }
    })
    expect(reply.statusCode).toBe(201)
    expect(reply.json().parentId).toBe(first.json().id)
  })

  it('rejects reply to missing parent', async () => {
    const anonId = await makeIdentity()
    const post = await makePost(anonId)
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/comments`,
      payload: { anonId, content: '回复', parentId: 999 }
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('PARENT_NOT_FOUND')
  })

  it('blocks sensitive comments', async () => {
    const anonId = await makeIdentity()
    const post = await makePost(anonId)
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/comments`,
      payload: { anonId, content: '代考代写了解一下' }
    })
    expect(res.statusCode).toBe(422)
  })

  it('lists comments', async () => {
    const anonId = await makeIdentity()
    const post = await makePost(anonId)
    await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/comments`,
      payload: { anonId, content: '评论A' }
    })
    const res = await app.inject({ method: 'GET', url: `/api/v1/wall/posts/${post.id}/comments` })
    expect(res.json().items).toHaveLength(1)
  })

  it('paginates comments', async () => {
    const anonId = await makeIdentity()
    const post = await makePost(anonId)
    for (let i = 0; i < 7; i += 1) {
      await app.inject({
        method: 'POST',
        url: `/api/v1/wall/posts/${post.id}/comments`,
        payload: { anonId, content: `评论${i}` }
      })
    }

    const first = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts/${post.id}/comments`
    })
    const firstBody = first.json()
    expect(firstBody.items).toHaveLength(5)
    expect(firstBody.total).toBe(7)
    expect(firstBody.page).toBe(1)
    expect(firstBody.hasMore).toBe(true)

    const second = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts/${post.id}/comments?page=2`
    })
    const secondBody = second.json()
    expect(secondBody.items).toHaveLength(2)
    expect(secondBody.page).toBe(2)
    expect(secondBody.hasMore).toBe(false)

    const custom = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts/${post.id}/comments?page=1&pageSize=2`
    })
    expect(custom.json().items).toHaveLength(2)
    expect(custom.json().hasMore).toBe(true)
  })
})

describe('post reports', () => {
  it('requires authentication', async () => {
    const anonId = await makeIdentity()
    const post = await makePost(anonId)
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/report`,
      payload: { reason: '违规' }
    })
    expect(res.statusCode).toBe(401)
  })

  it('requires a reason', async () => {
    const anonId = await makeIdentity()
    const post = await makePost(anonId)
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/report`,
      payload: { anonId, reason: '' }
    })
    expect(res.statusCode).toBe(400)
  })

  it('auto-hides a post after 3 reports', async () => {
    const post = await makePost(await makeIdentity())
    for (let i = 0; i < 2; i++) {
      const reporter = await makeIdentity()
      const r = await app.inject({
        method: 'POST',
        url: `/api/v1/wall/posts/${post.id}/report`,
        payload: { anonId: reporter, reason: '垃圾广告' }
      })
      expect(r.json().autoHidden).toBe(false)
    }
    const third = await makeIdentity()
    const r3 = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/report`,
      payload: { anonId: third, reason: '垃圾广告' }
    })
    expect(r3.json().autoHidden).toBe(true)
    // 普通列表中不再出现
    const list = await app.inject({ method: 'GET', url: '/api/v1/wall/posts' })
    expect(list.json().items).toHaveLength(0)
  })

  it('returns 404 for missing target', async () => {
    const anonId = await makeIdentity()
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/wall/posts/999/report',
      payload: { anonId, reason: '违规' }
    })
    expect(res.statusCode).toBe(404)
  })
})
