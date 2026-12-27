import { randomBytes } from 'node:crypto'
import type {
  AnonymousIdentity,
  AuditEntry,
  CreatePostInput,
  LikeResult,
  PagedResult,
  PostSort,
  Report,
  ReportTarget,
  SensitiveHit,
  SensitiveResult,
  WallComment,
  WallPost
} from '@campusmesh/shared'

// ============ 匿名用户 ============

interface AnonymousUser {
  anonId: string
  nickname: string
  createdAt: string
}

const users = new Map<string, AnonymousUser>()

export function createAnonymousIdentity(nickname?: string): AnonymousIdentity {
  const anonId = `u_${randomBytes(3).toString('hex')}`
  const name = nickname?.trim() || `匿名同学#${randomBytes(2).toString('hex').toUpperCase()}`
  users.set(anonId, { anonId, nickname: name, createdAt: new Date().toISOString() })
  return {
    anonId,
    nickname: name,
    token: randomBytes(24).toString('base64url'),
    expiresIn: 86400
  }
}

export function getUser(anonId: string): AnonymousUser | undefined {
  return users.get(anonId)
}

// ============ 内存数据集合 ============

const posts = new Map<number, WallPost>()
const comments = new Map<number, WallComment>()
const likes = new Set<string>()
const reports = new Map<number, Report>()
const audits: AuditEntry[] = []

let seq = 0
function nextId(): number {
  seq += 1
  return seq
}

// ============ 敏感词过滤 #9 ============

const SENSITIVE_WORDS = ['加微信', '刷单', '赌博', '色情', '诈骗', '代考', '代写', '裸贷']

export function detectSensitive(text: string): SensitiveResult {
  const hits: SensitiveHit[] = []
  for (const word of SENSITIVE_WORDS) {
    let from = 0
    let idx = text.indexOf(word, from)
    while (idx !== -1) {
      hits.push({ word, index: idx })
      from = idx + word.length
      idx = text.indexOf(word, from)
    }
  }
  hits.sort((a, b) => a.index - b.index)
  let sanitized = text
  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i]
    sanitized =
      sanitized.slice(0, h.index) + '*'.repeat(h.word.length) + sanitized.slice(h.index + h.word.length)
  }
  return { filtered: hits.length > 0, hits, sanitized }
}

// ============ 热度计算 #8 ============

// 热度 = (点赞×1 + 评论×2) / (年龄小时 + 2)^1.5，随时间衰减
export function computeHotScore(post: WallPost, now: number = Date.now()): number {
  const createdMs = Date.parse(post.createdAt)
  const ageHours = Math.max(0, (now - createdMs) / 3_600_000)
  const raw = (post.likeCount + post.commentCount * 2) / Math.pow(ageHours + 2, 1.5)
  return Math.round(raw * 10_000) / 10_000
}

export function recomputeHotness(now: number = Date.now()): void {
  for (const post of posts.values()) {
    post.hotScore = computeHotScore(post, now)
  }
}

// ============ 帖子 #7 ============

export function createPost(input: CreatePostInput, now: number = Date.now()): WallPost {
  const author = users.get(input.anonId)
  const post: WallPost = {
    id: nextId(),
    tag: input.tag,
    content: input.content,
    image: input.image,
    authorAnonId: input.anonId,
    authorName: author?.nickname ?? '匿名同学',
    createdAt: new Date(now).toISOString(),
    likeCount: 0,
    commentCount: 0,
    hotScore: 0,
    hidden: false
  }
  post.hotScore = computeHotScore(post, now)
  posts.set(post.id, post)
  return post
}

export function getPost(id: number): WallPost | undefined {
  return posts.get(id)
}

export interface ListPostOptions {
  page?: number
  pageSize?: number
  tag?: string
  sort?: PostSort
  includeHidden?: boolean
  now?: number
}

export function listPosts(options: ListPostOptions = {}): PagedResult<WallPost> {
  const page = Math.max(1, options.page ?? 1)
  const pageSize = options.pageSize ?? 10
  const now = options.now ?? Date.now()

  let list = Array.from(posts.values()).filter((p) => options.includeHidden || !p.hidden)
  if (options.tag) {
    list = list.filter((p) => p.tag === options.tag)
  }

  if (options.sort === 'hot') {
    for (const p of list) p.hotScore = computeHotScore(p, now)
    list.sort((a, b) => b.hotScore - a.hotScore || b.id - a.id)
  } else {
    list.sort((a, b) => b.id - a.id)
  }

  const total = list.length
  const start = (page - 1) * pageSize
  const items = list.slice(start, start + pageSize)
  return { items, page, pageSize, total, hasMore: start + pageSize < total }
}

// ============ 点赞 #8 ============

export function toggleLike(postId: number, anonId: string, now: number = Date.now()): LikeResult {
  const post = posts.get(postId)
  if (!post) {
    throw new Error('POST_NOT_FOUND')
  }
  const key = `${postId}:${anonId}`
  let liked: boolean
  if (likes.has(key)) {
    likes.delete(key)
    post.likeCount = Math.max(0, post.likeCount - 1)
    liked = false
  } else {
    likes.add(key)
    post.likeCount += 1
    liked = true
  }
  post.hotScore = computeHotScore(post, now)
  return { liked, likeCount: post.likeCount }
}

export function hasLiked(postId: number, anonId: string): boolean {
  return likes.has(`${postId}:${anonId}`)
}

// ============ 评论 #8 ============

export interface AddCommentInput {
  postId: number
  parentId: number | null
  anonId: string
  content: string
}

export function addComment(input: AddCommentInput, now: number = Date.now()): WallComment {
  const post = posts.get(input.postId)
  if (!post) {
    throw new Error('POST_NOT_FOUND')
  }
  if (input.parentId !== null && !comments.has(input.parentId)) {
    throw new Error('PARENT_NOT_FOUND')
  }
  const author = users.get(input.anonId)
  const comment: WallComment = {
    id: nextId(),
    postId: input.postId,
    parentId: input.parentId,
    authorAnonId: input.anonId,
    authorName: author?.nickname ?? '匿名同学',
    content: input.content,
    createdAt: new Date(now).toISOString(),
    hidden: false
  }
  comments.set(comment.id, comment)
  post.commentCount += 1
  post.hotScore = computeHotScore(post, now)
  return comment
}

export function listComments(postId: number, includeHidden = false): WallComment[] {
  return Array.from(comments.values())
    .filter((c) => c.postId === postId && (includeHidden || !c.hidden))
    .sort((a, b) => a.id - b.id)
}

export function listCommentsPaged(
  postId: number,
  page: number,
  pageSize: number,
  includeHidden = false
): PagedResult<WallComment> {
  const safePage = Math.max(1, page)
  const safePageSize = Math.max(1, pageSize)
  const all = listComments(postId, includeHidden)
  const total = all.length
  const start = (safePage - 1) * safePageSize
  const items = all.slice(start, start + safePageSize)
  return {
    items,
    page: safePage,
    pageSize: safePageSize,
    total,
    hasMore: start + items.length < total
  }
}

// ============ 举报 #9 ============

const REPORT_THRESHOLD = 3

function addAudit(action: string, actor: string, target: string, detail: string): AuditEntry {
  const entry: AuditEntry = {
    id: nextId(),
    action,
    actor,
    target,
    detail,
    createdAt: new Date().toISOString()
  }
  audits.push(entry)
  return entry
}

export function createReport(
  targetType: ReportTarget,
  targetId: number,
  reason: string,
  anonId: string
): { report: Report; autoHidden: boolean } {
  const target = targetType === 'post' ? posts.get(targetId) : comments.get(targetId)
  if (!target) {
    throw new Error('TARGET_NOT_FOUND')
  }
  const report: Report = {
    id: nextId(),
    targetType,
    targetId,
    reason,
    anonId,
    createdAt: new Date().toISOString(),
    status: 'open'
  }
  reports.set(report.id, report)

  const openCount = Array.from(reports.values()).filter(
    (r) => r.targetType === targetType && r.targetId === targetId && r.status === 'open'
  ).length

  let autoHidden = false
  if (openCount >= REPORT_THRESHOLD) {
    target.hidden = true
    autoHidden = true
    addAudit(
      'AUTO_HIDE',
      'system',
      `${targetType}#${targetId}`,
      `同一目标累计 ${openCount} 次举报，自动隐藏`
    )
  }
  return { report, autoHidden }
}

export function listReports(status?: Report['status']): Report[] {
  return Array.from(reports.values())
    .filter((r) => !status || r.status === status)
    .sort((a, b) => a.id - b.id)
}

export function resolveReport(
  reportId: number,
  action: 'hide' | 'restore' | 'dismiss',
  actor: string
): Report {
  const report = reports.get(reportId)
  if (!report) {
    throw new Error('REPORT_NOT_FOUND')
  }
  const target =
    report.targetType === 'post' ? posts.get(report.targetId) : comments.get(report.targetId)

  if (action === 'hide') {
    if (target) target.hidden = true
    report.status = 'resolved'
  } else if (action === 'restore') {
    if (target) target.hidden = false
    report.status = 'dismissed'
  } else {
    report.status = 'dismissed'
  }

  addAudit(
    `MODERATE_${action.toUpperCase()}`,
    actor,
    `${report.targetType}#${report.targetId}`,
    `举报 #${report.id} 处理结果：${action}`
  )
  return report
}

export function listAudit(): AuditEntry[] {
  return Array.from(audits)
}

// ============ 重置（测试用） ============

export function resetStore(): void {
  users.clear()
  posts.clear()
  comments.clear()
  likes.clear()
  reports.clear()
  audits.length = 0
  seq = 0
}
