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

async function makePost(anonId: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/wall/posts',
    payload: { anonId, content: '测试帖子', tag: '树洞' }
  })
  return res.json()
}

describe('POST /api/v1/moderation/check', () => {
  it('detects sensitive words without blocking', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/moderation/check',
      payload: { text: '这里有诈骗信息' }
    })
    const body = res.json()
    expect(body.filtered).toBe(true)
    expect(body.hits[0].word).toBe('诈骗')
    expect(body.sanitized).toContain('**')
  })

  it('returns clean result for normal text', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/moderation/check',
      payload: { text: '完全正常的内容' }
    })
    expect(res.json().filtered).toBe(false)
  })
})

describe('comment reports and auto hide', () => {
  it('auto-hides a comment after 3 reports', async () => {
    const owner = await makeIdentity()
    const post = await makePost(owner)
    const commentRes = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/comments`,
      payload: { anonId: owner, content: '一条评论' }
    })
    const commentId = commentRes.json().id
    for (let i = 0; i < 3; i++) {
      const reporter = await makeIdentity()
      await app.inject({
        method: 'POST',
        url: `/api/v1/wall/comments/${commentId}/report`,
        payload: { anonId: reporter, reason: '不当言论' }
      })
    }
    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/wall/posts/${post.id}/comments`
    })
    expect(list.json().items).toHaveLength(0)
  })
})

describe('GET /api/v1/reports', () => {
  it('lists all reports and supports status filter', async () => {
    const owner = await makeIdentity()
    const post = await makePost(owner)
    const reporter = await makeIdentity()
    await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/report`,
      payload: { anonId: reporter, reason: '违规' }
    })
    const all = await app.inject({ method: 'GET', url: '/api/v1/reports' })
    expect(all.json().items).toHaveLength(1)
    const open = await app.inject({ method: 'GET', url: '/api/v1/reports?status=open' })
    expect(open.json().items).toHaveLength(1)
    const resolved = await app.inject({ method: 'GET', url: '/api/v1/reports?status=resolved' })
    expect(resolved.json().items).toHaveLength(0)
  })
})

describe('POST /api/v1/reports/:id/resolve', () => {
  async function seedReport() {
    const owner = await makeIdentity()
    const post = await makePost(owner)
    const reporter = await makeIdentity()
    const r = await app.inject({
      method: 'POST',
      url: `/api/v1/wall/posts/${post.id}/report`,
      payload: { anonId: reporter, reason: '违规' }
    })
    return { reportId: r.json().report.id, postId: post.id }
  }

  it('requires an actor', async () => {
    const { reportId } = await seedReport()
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/reports/${reportId}/resolve`,
      payload: { action: 'hide' }
    })
    expect(res.statusCode).toBe(401)
  })

  it('rejects invalid action', async () => {
    const { reportId } = await seedReport()
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/reports/${reportId}/resolve`,
      payload: { actor: 'admin', action: 'unknown' }
    })
    expect(res.statusCode).toBe(400)
  })

  it('hides the target on hide action', async () => {
    const { reportId, postId } = await seedReport()
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/reports/${reportId}/resolve`,
      payload: { actor: 'admin', action: 'hide' }
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().status).toBe('resolved')
    const single = await app.inject({ method: 'GET', url: `/api/v1/wall/posts/${postId}` })
    expect(single.statusCode).toBe(404)
  })

  it('restores the target on restore action', async () => {
    const { reportId, postId } = await seedReport()
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/reports/${reportId}/resolve`,
      payload: { actor: 'admin', action: 'restore' }
    })
    expect(res.json().status).toBe('dismissed')
    const single = await app.inject({ method: 'GET', url: `/api/v1/wall/posts/${postId}` })
    expect(single.statusCode).toBe(200)
  })

  it('returns 404 for missing report', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/reports/999/resolve',
      payload: { actor: 'admin', action: 'dismiss' }
    })
    expect(res.statusCode).toBe(404)
  })
})

describe('GET /api/v1/audit', () => {
  it('records auto-hide and moderation actions', async () => {
    const owner = await makeIdentity()
    const post = await makePost(owner)
    // 触发自动隐藏
    for (let i = 0; i < 3; i++) {
      const reporter = await makeIdentity()
      await app.inject({
        method: 'POST',
        url: `/api/v1/wall/posts/${post.id}/report`,
        payload: { anonId: reporter, reason: '广告' }
      })
    }
    let audit = (await app.inject({ method: 'GET', url: '/api/v1/audit' })).json().items
    expect(audit.some((a: { action: string }) => a.action === 'AUTO_HIDE')).toBe(true)

    // 再处理一条举报，验证管理端审计
    const reports = (await app.inject({ method: 'GET', url: '/api/v1/reports' })).json().items
    await app.inject({
      method: 'POST',
      url: `/api/v1/reports/${reports[0].id}/resolve`,
      payload: { actor: 'admin', action: 'restore' }
    })
    audit = (await app.inject({ method: 'GET', url: '/api/v1/audit' })).json().items
    expect(audit.some((a: { action: string }) => a.action.startsWith('MODERATE_'))).toBe(true)
  })
})
