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

// ===== Issue #11：WebRTC 1v1 私聊与 DataChannel 共享契约 =====

export interface SignalMessage {
  type: string
  roomId?: string
  passcode?: string
  from?: string
  to?: string
  selfId?: string
  peerId?: string
  peers?: string[]
  payload?: unknown
  code?: string
  message?: string
  ts?: number
}

export interface IceServerConfig {
  urls: string | string[]
  username?: string
  credential?: string
}

export interface IceConfigResponse {
  iceServers: IceServerConfig[]
  turnConfigured: boolean
}

export type ChatConnectionKind = 'connecting' | 'direct' | 'relay' | 'reconnecting' | 'offline'

// ===== Issue #13：AI 网关前后端共享契约 =====

export type ChatRole = 'system' | 'user' | 'assistant'

export interface ChatMessage {
  role: ChatRole
  content: string
}

export interface AiChatRequest {
  messages: ChatMessage[]
  persona?: string
  /** Issue #15：自定义人设的 system prompt（最长 2000 字）；仅在 messages 无 system 时注入 */
  personaPrompt?: string
  model?: string
  temperature?: number
  stream?: boolean
}

export type AiChatChunk =
  | { type: 'delta'; content: string }
  | { type: 'done'; usage?: { promptTokens?: number; completionTokens?: number } }
  | { type: 'error'; code: AiErrorCode; message: string }

export type AiErrorCode =
  | 'INVALID_REQUEST'
  | 'AI_UNAVAILABLE'
  | 'AI_RATE_LIMITED'
  | 'AI_TIMEOUT'
  | 'AI_UPSTREAM_ERROR'

export interface AiChatErrorBody {
  code: AiErrorCode
  message: string
  retryAfterMs?: number
}

// ===== Issue #16/#17：二课活动与总结 =====

export interface ActivityItem {
  id: string
  title: string
  description: string
  startTime?: string
  location?: string
  credits?: number
  sourceUrl: string
  categories: string[]
  attachments: string[]
  publishedAt: string
  fetchedAt: string
  contentHash: string
}

export interface ActivityListResponse {
  items: ActivityItem[]
  total: number
  stale: boolean
  fetchedAt: string
}

export type SummaryStyle = '正式' | '朴实' | '生动'

export interface SummaryRequest {
  title: string
  meta?: string
  points: string[]
  style?: SummaryStyle
  target?: number
}

export interface SummaryResponse {
  summary: string
  source: 'template' | 'ai'
  generatedAt: string
}
