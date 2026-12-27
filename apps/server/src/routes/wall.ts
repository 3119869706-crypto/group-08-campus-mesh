import type { FastifyPluginAsync, FastifyReply } from 'fastify'
import { POST_TAGS, type PostSort } from '@campusmesh/shared'
import {
  addComment,
  createPost,
  createReport,
  detectSensitive,
  getPost,
  getUser,
  listCommentsPaged,
  listPosts,
  toggleLike
} from '../store'

const MAX_POST_LEN = 2000
const MAX_COMMENT_LEN = 500
const COMMENT_PAGE_SIZE = 5

function notAuthenticated(reply: FastifyReply) {
  return reply.code(401).send({ code: 'NOT_AUTHENTICATED', message: '请先创建匿名身份' })
}

export const wallRoutes: FastifyPluginAsync = async (app) => {
  // ---------- 帖子 ----------

  app.post<{
    Body: { tag: (typeof POST_TAGS)[number]; content?: string; image?: string; anonId?: string }
  }>('/wall/posts', async (request, reply) => {
    const { tag, content, image, anonId } = request.body ?? {}
    if (!anonId || !getUser(anonId)) return notAuthenticated(reply)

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
    Querystring: { page?: string; pageSize?: string; tag?: string; sort?: string }
  }>('/wall/posts', async (request) => {
    const { page, pageSize, tag, sort } = request.query
    const options: Parameters<typeof listPosts>[0] = {
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 10,
      tag: tag || undefined,
      sort: sort === 'hot' ? 'hot' : ('latest' as PostSort)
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
