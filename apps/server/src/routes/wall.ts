import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import { POST_TAGS, type PostSort } from '@campusmesh/shared'
import {
  addComment,
  createPost,
  createReport,
  detectSensitive,
  getPost,
  getProfile,
  getUser,
  listCommentsPaged,
  listPosts,
  MAX_POST_PAGE_SIZE,
  toggleLike,
  verifyAnonymousToken
} from '../store'

const MAX_POST_LEN = 2000
const MAX_COMMENT_LEN = 500
const COMMENT_PAGE_SIZE = 5
const DEFAULT_POST_PAGE_SIZE = 10
const MAX_QUERY_LEN = 80
const MAX_QUERY_IDS = 100

function notAuthenticated(reply: FastifyReply) {
  return reply.code(401).send({ code: 'NOT_AUTHENTICATED', message: '请先创建匿名身份' })
}

/**
 * 公开资料模式写操作的令牌校验（抗顶替）。
 *
 * 规则：
 * - 用户资料为 public 模式时，发帖/评论必须携带与 anonId 匹配的
 *   `x-anon-token`（createAnonymousIdentity 返回、由本机 localStorage 保存）。
 *   缺失令牌返回 401 TOKEN_REQUIRED，错误令牌返回 401 INVALID_TOKEN。
 * - 未创建资料或资料为 anonymous 模式时保持原有行为，不要求令牌。
 * - 资料注册/更新本身改用 ECDSA 签名鉴权，见 routes/profile.ts。
 */
function requirePublicWriteToken(
  request: FastifyRequest,
  reply: FastifyReply,
  anonId: string
): boolean {
  const profile = getProfile(anonId)
  if (profile?.mode !== 'public') return true
  const header = request.headers['x-anon-token']
  const token = Array.isArray(header) ? header[0] : header
  if (!token) {
    reply.code(401).send({
      code: 'TOKEN_REQUIRED',
      message: '公开资料模式需要本机身份令牌，请到「我的」重新进入或重置本机身份'
    })
    return false
  }
  if (!verifyAnonymousToken(anonId, token)) {
    reply.code(401).send({
      code: 'INVALID_TOKEN',
      message: '身份令牌无效，请到「我的」重置本机匿名身份'
    })
    return false
  }
  return true
}

/** 重复的查询参数会被解析成数组；统一取第一个值，避免类型异常变成 500 */
function firstQueryValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

function sanitizePage(value: string | undefined): number {
  const n = Number(value)
  return Number.isFinite(n) ? Math.max(1, Math.trunc(n)) : 1
}

function sanitizePageSize(value: string | undefined): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return DEFAULT_POST_PAGE_SIZE
  return Math.min(MAX_POST_PAGE_SIZE, Math.max(1, Math.trunc(n)))
}

/**
 * 解析逗号分隔的帖子 id：非法 token 直接忽略并去重。
 * 空参数视为未提供；参数存在但没有任何合法 id 时返回空数组（即无匹配结果）。
 */
function parseIds(raw: string | undefined): { ids?: number[]; tooMany: boolean } {
  if (raw === undefined || raw.trim() === '') return { tooMany: false }
  const unique = new Set<number>()
  for (const token of raw.split(',')) {
    const trimmed = token.trim()
    if (!/^\d+$/.test(trimmed)) continue
    const n = Number(trimmed)
    if (Number.isSafeInteger(n) && n > 0) unique.add(n)
  }
  if (unique.size > MAX_QUERY_IDS) return { ids: [], tooMany: true }
  return { ids: [...unique], tooMany: false }
}

export const wallRoutes: FastifyPluginAsync = async (app) => {
  // ---------- 帖子 ----------

  app.post<{
    Body: { tag: (typeof POST_TAGS)[number]; content?: string; image?: string; anonId?: string }
  }>('/wall/posts', async (request, reply) => {
    const { tag, content, image, anonId } = request.body ?? {}
    if (!anonId || !getUser(anonId)) return notAuthenticated(reply)
    if (!requirePublicWriteToken(request, reply, anonId)) return

    const text = (content ?? '').trim()
    if (!text) {
      return reply.code(400).send({ code: 'CONTENT_EMPTY', message: '正文不能为空' })
    }
    if (text.length > MAX_POST_LEN) {
      return reply.code(400).send({ code: 'CONTENT_TOO_LONG', message: `正文不能超过 ${MAX_POST_LEN} 字` })
    }
    if (!POST_TAGS.includes(tag)) {
      return reply.code(400).send({ code: 'INVALID_TAG', message: '请选择有效的分类' })
    }

    const sensitive = detectSensitive(text)
    if (sensitive.filtered) {
      return reply.code(422).send({
        code: 'SENSITIVE_BLOCKED',
        message: '内容包含敏感词，请修改后再发布',
        hits: sensitive.hits
      })
    }

    const post = createPost({ tag, content: text, image, anonId })
    return reply.code(201).send(post)
  })

  app.get<{
    Querystring: {
      page?: string | string[]
      pageSize?: string | string[]
      tag?: string | string[]
      sort?: string | string[]
      q?: string | string[]
      authorAnonId?: string | string[]
      ids?: string | string[]
    }
  }>('/wall/posts', async (request, reply) => {
    const page = firstQueryValue(request.query.page)
    const pageSize = firstQueryValue(request.query.pageSize)
    const tag = firstQueryValue(request.query.tag)
    const sort = firstQueryValue(request.query.sort)
    const q = firstQueryValue(request.query.q)
    const authorAnonId = firstQueryValue(request.query.authorAnonId)
    const ids = firstQueryValue(request.query.ids)
    const keyword = (q ?? '').trim()
    if (keyword.length > MAX_QUERY_LEN) {
      return reply
        .code(400)
        .send({ code: 'QUERY_TOO_LONG', message: `搜索关键词不能超过 ${MAX_QUERY_LEN} 字` })
    }
    const parsedIds = parseIds(ids)
    if (parsedIds.tooMany) {
      return reply
        .code(400)
        .send({ code: 'TOO_MANY_IDS', message: `一次最多查询 ${MAX_QUERY_IDS} 个帖子` })
    }
    const options: Parameters<typeof listPosts>[0] = {
      page: sanitizePage(page),
      pageSize: sanitizePageSize(pageSize),
      tag: tag || undefined,
      sort: sort === 'hot' ? 'hot' : ('latest' as PostSort),
      q: keyword || undefined,
      authorAnonId: authorAnonId?.trim() || undefined,
      ids: parsedIds.ids
    }
    return listPosts(options)
  })

  app.get<{ Params: { id: string } }>('/wall/posts/:id', async (request, reply) => {
    const post = getPost(Number(request.params.id))
    if (!post || post.hidden) {
      return reply.code(404).send({ code: 'NOT_FOUND', message: '帖子不存在或已被隐藏' })
    }
    return post
  })

  // ---------- 点赞（幂等） ----------

  app.post<{ Params: { id: string }; Body: { anonId?: string } }>(
    '/wall/posts/:id/like',
    async (request, reply) => {
      const { anonId } = request.body ?? {}
      if (!anonId || !getUser(anonId)) return notAuthenticated(reply)
      try {
        return toggleLike(Number(request.params.id), anonId)
      } catch (e) {
        if (e instanceof Error && e.message === 'POST_NOT_FOUND') {
          return reply.code(404).send({ code: 'NOT_FOUND', message: '帖子不存在' })
        }
        throw e
      }
    }
  )

  // ---------- 评论 ----------

  app.get<{
    Params: { id: string }
    Querystring: { page?: string; pageSize?: string }
  }>('/wall/posts/:id/comments', async (request) => {
    const page = request.query.page ? Number(request.query.page) : 1
    const pageSize = request.query.pageSize ? Number(request.query.pageSize) : COMMENT_PAGE_SIZE
    return listCommentsPaged(Number(request.params.id), page, pageSize)
  })

  app.post<{
    Params: { id: string }
    Body: { anonId?: string; content?: string; parentId?: number | null }
  }>('/wall/posts/:id/comments', async (request, reply) => {
    const { anonId, content, parentId } = request.body ?? {}
    if (!anonId || !getUser(anonId)) return notAuthenticated(reply)
    if (!requirePublicWriteToken(request, reply, anonId)) return

    const text = (content ?? '').trim()
    if (!text) {
      return reply.code(400).send({ code: 'COMMENT_EMPTY', message: '评论内容不能为空' })
    }
    if (text.length > MAX_COMMENT_LEN) {
      return reply
        .code(400)
        .send({ code: 'COMMENT_TOO_LONG', message: `评论不能超过 ${MAX_COMMENT_LEN} 字` })
    }

    const sensitive = detectSensitive(text)
    if (sensitive.filtered) {
      return reply.code(422).send({
        code: 'SENSITIVE_BLOCKED',
        message: '评论包含敏感词，请修改后再发布',
        hits: sensitive.hits
      })
    }

    try {
      const comment = addComment({
        postId: Number(request.params.id),
        parentId: parentId ?? null,
        anonId,
        content: text
      })
      return reply.code(201).send(comment)
    } catch (e) {
      if (e instanceof Error && e.message === 'POST_NOT_FOUND') {
        return reply.code(404).send({ code: 'NOT_FOUND', message: '帖子不存在' })
      }
      if (e instanceof Error && e.message === 'PARENT_NOT_FOUND') {
        return reply.code(400).send({ code: 'PARENT_NOT_FOUND', message: '回复的评论不存在' })
      }
      throw e
    }
  })

  // ---------- 举报 ----------

  app.post<{ Params: { id: string }; Body: { anonId?: string; reason?: string } }>(
    '/wall/posts/:id/report',
    async (request, reply) => {
      const { anonId, reason } = request.body ?? {}
      if (!anonId || !getUser(anonId)) return notAuthenticated(reply)
      const text = (reason ?? '').trim()
      if (!text) {
        return reply.code(400).send({ code: 'REASON_EMPTY', message: '请填写举报原因' })
      }
      try {
        const result = createReport('post', Number(request.params.id), text, anonId)
        return reply.code(201).send(result)
      } catch (e) {
        if (e instanceof Error && e.message === 'TARGET_NOT_FOUND') {
          return reply.code(404).send({ code: 'NOT_FOUND', message: '举报对象不存在' })
        }
        throw e
      }
    }
  )

  app.post<{ Params: { id: string }; Body: { anonId?: string; reason?: string } }>(
    '/wall/comments/:id/report',
    async (request, reply) => {
      const { anonId, reason } = request.body ?? {}
      if (!anonId || !getUser(anonId)) return notAuthenticated(reply)
      const text = (reason ?? '').trim()
      if (!text) {
        return reply.code(400).send({ code: 'REASON_EMPTY', message: '请填写举报原因' })
      }
      try {
        const result = createReport('comment', Number(request.params.id), text, anonId)
        return reply.code(201).send(result)
      } catch (e) {
        if (e instanceof Error && e.message === 'TARGET_NOT_FOUND') {
          return reply.code(404).send({ code: 'NOT_FOUND', message: '举报对象不存在' })
        }
        throw e
      }
    }
  )
}
