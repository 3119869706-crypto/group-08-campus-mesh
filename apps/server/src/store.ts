import { randomBytes, timingSafeEqual } from 'node:crypto'
import type {
  AnonymousIdentity,
  AuditEntry,
  CreatePostInput,
  LikeResult,
  PagedResult,
  PostSort,
  PublicProfile,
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
  /** 身份令牌：仅在创建时返回给客户端，之后通过 x-anon-token 校验公开资料写操作。 */
  token: string
  createdAt: string
}

const users = new Map<string, AnonymousUser>()

export function createAnonymousIdentity(nickname?: string): AnonymousIdentity {
  const anonId = `u_${randomBytes(3).toString('hex')}`
  const name = nickname?.trim() || `匿名同学#${randomBytes(2).toString('hex').toUpperCase()}`
  const token = randomBytes(24).toString('base64url')
  users.set(anonId, { anonId, nickname: name, token, createdAt: new Date().toISOString() })
  return {
    anonId,
    nickname: name,
    token,
    expiresIn: 86400
  }
}

export function getUser(anonId: string): AnonymousUser | undefined {
  return users.get(anonId)
}

/**
 * 校验 createAnonymousIdentity 返回的身份令牌（定长比较，避免时序侧信道）。
 * 规则：资料公开模式下的发帖/评论必须携带匹配的 x-anon-token；
 * 匿名模式与旧的无资料用户不需要令牌，保持原有行为。
 */
export function verifyAnonymousToken(anonId: string, token: string | null | undefined): boolean {
  if (!token) return false
  const user = users.get(anonId)
  if (!user) return false
  const expected = Buffer.from(user.token, 'utf8')
  const actual = Buffer.from(token, 'utf8')
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

// ============ 个人资料与身份特征码 ============

/** 内存中的资料记录：公开视图 + 客户端签名（供审计/复验）。 */
export interface StoredProfile extends PublicProfile {
  signature: string
}

const profiles = new Map<string, StoredProfile>()
/** 身份码 -> anonId，用于检测“同一身份码被其他匿名身份占用”。 */
const profileCodeOwners = new Map<string, string>()

export function getProfile(anonId: string): StoredProfile | undefined {
  return profiles.get(anonId)
}

export function getProfileByCode(code: string): StoredProfile | undefined {
  const owner = profileCodeOwners.get(code)
  return owner ? profiles.get(owner) : undefined
}

export function saveProfile(profile: StoredProfile): void {
  profiles.set(profile.anonId, profile)
  profileCodeOwners.set(profile.code, profile.anonId)
}

/** 对外公开视图，不包含签名。 */
export function toPublicProfile(profile: StoredProfile): PublicProfile {
  return {
    anonId: profile.anonId,
    code: profile.code,
    displayName: profile.displayName,
    school: profile.school,
    major: profile.major,
    grade: profile.grade,
    bio: profile.bio,
    mode: profile.mode,
    publicKey: profile.publicKey,
    updatedAt: profile.updatedAt
  }
}

/** 公开接口可读取的资料：匿名模式不通过公开接口暴露资料内容。 */
export function getPublicProfile(anonId: string): PublicProfile | undefined {
  const profile = profiles.get(anonId)
  if (!profile || profile.mode !== 'public') return undefined
  return toPublicProfile(profile)
}

/** 校园墙署名：公开资料模式用资料昵称 + 身份码；否则沿用匿名昵称、不带身份码。 */
function wallAuthorOf(anonId: string): { authorName: string; authorCode?: string } {
  const profile = profiles.get(anonId)
  if (profile?.mode === 'public') {
    return { authorName: profile.displayName, authorCode: profile.code }
  }
  const user = users.get(anonId)
  return { authorName: user?.nickname ?? '匿名同学' }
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
  const author = wallAuthorOf(input.anonId)
  const post: WallPost = {
    id: nextId(),
    tag: input.tag,
    content: input.content,
    image: input.image,
    authorAnonId: input.anonId,
    authorName: author.authorName,
    ...(author.authorCode ? { authorCode: author.authorCode } : {}),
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

export const MAX_POST_PAGE_SIZE = 100

export interface ListPostOptions {
  page?: number
  pageSize?: number
  tag?: string
  sort?: PostSort
  /** 关键词：匹配正文、作者昵称或分类（不区分大小写） */
  q?: string
  /** 仅返回指定帖子 id；空数组表示过滤后没有结果 */
  ids?: number[]
  /** 仅返回指定匿名身份发布的帖子 */
  authorAnonId?: string
  includeHidden?: boolean
  now?: number
}

export function listPosts(options: ListPostOptions = {}): PagedResult<WallPost> {
  const rawPage = options.page ?? 1
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.trunc(rawPage)) : 1
  const rawPageSize = options.pageSize ?? 10
  const pageSize = Number.isFinite(rawPageSize)
    ? Math.min(MAX_POST_PAGE_SIZE, Math.max(1, Math.trunc(rawPageSize)))
    : 10
  const now = options.now ?? Date.now()

  let list = Array.from(posts.values()).filter((p) => options.includeHidden || !p.hidden)
  if (options.tag) {
    list = list.filter((p) => p.tag === options.tag)
  }
  const q = options.q?.trim().toLowerCase()
  if (q) {
    list = list.filter(
      (p) =>
        p.content.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        p.tag.toLowerCase().includes(q)
    )
  }
  const authorAnonId = options.authorAnonId?.trim()
  if (authorAnonId) {
    list = list.filter((p) => p.authorAnonId === authorAnonId)
  }
  if (options.ids !== undefined) {
    // 忽略非法 id（负数、小数、NaN 等）；若没有任何合法 id，则结果为空
    const wanted = new Set(options.ids.filter((id) => Number.isInteger(id) && id > 0))
    list = list.filter((p) => wanted.has(p.id))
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
  const author = wallAuthorOf(input.anonId)
  const comment: WallComment = {
    id: nextId(),
    postId: input.postId,
    parentId: input.parentId,
    authorAnonId: input.anonId,
    authorName: author.authorName,
    ...(author.authorCode ? { authorCode: author.authorCode } : {}),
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
  profiles.clear()
  profileCodeOwners.clear()
  posts.clear()
  comments.clear()
  likes.clear()
  reports.clear()
  audits.length = 0
  seq = 0
}
