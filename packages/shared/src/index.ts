export interface AnonymousIdentity {
  anonId: string
  nickname: string
  token: string
  expiresIn: number
}

export interface HealthStatus {
  status: 'ok'
  time: string
}

export interface ApiError {
  code: string
  message: string
  requestId?: string
}

// ============ 校园墙 #7 ============

export type PostTag = '树洞' | '求助' | '闲置' | '失物' | '其他'

export const POST_TAGS: PostTag[] = ['树洞', '求助', '闲置', '失物', '其他']

export interface WallPost {
  id: number
  tag: PostTag
  content: string
  image?: string
  authorAnonId: string
  authorName: string
  createdAt: string
  likeCount: number
  commentCount: number
  hotScore: number
  hidden: boolean
}

export interface CreatePostInput {
  tag: PostTag
  content: string
  image?: string
  anonId: string
}

// ============ 评论 / 点赞 #8 ============

export interface WallComment {
  id: number
  postId: number
  parentId: number | null
  authorAnonId: string
  authorName: string
  content: string
  createdAt: string
  hidden: boolean
}

export interface LikeResult {
  liked: boolean
  likeCount: number
}

export type PostSort = 'latest' | 'hot'

// ============ 内容过滤 / 举报 #9 ============

export interface SensitiveHit {
  word: string
  index: number
}

export interface SensitiveResult {
  filtered: boolean
  hits: SensitiveHit[]
  sanitized: string
}

export type ReportTarget = 'post' | 'comment'
export type ReportStatus = 'open' | 'resolved' | 'dismissed'

export interface Report {
  id: number
  targetType: ReportTarget
  targetId: number
  reason: string
  anonId: string
  createdAt: string
  status: ReportStatus
}

export interface AuditEntry {
  id: number
  action: string
  actor: string
  target: string
  detail: string
  createdAt: string
}

// ============ 通用分页 #7 ============

export interface PagedResult<T> {
  items: T[]
  page: number
  pageSize: number
  total: number
  hasMore: boolean
}
