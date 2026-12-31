export interface AnonymousIdentity {
  anonId: string
  nickname: string
  token: string
  expiresIn: number
}

// ============ 个人资料与身份特征码 ============

export type ProfileMode = 'public' | 'anonymous'

/** 资料字段长度上限（按 JS 字符串长度计）。displayName 必填，其余可选。 */
export const PROFILE_FIELD_LIMITS = {
  displayName: 24,
  school: 40,
  major: 40,
  grade: 20,
  bio: 200
} as const

/** 签名/校验前拼接的域分隔前缀，避免签名被其他用途复用。 */
export const PROFILE_SIGNING_CONTEXT = 'CampusMeshProfile:v1\n'

/** 身份特征码格式：CM-XXXX-XXXX-XXXX，12 位大写十六进制。 */
export const IDENTITY_CODE_PATTERN = /^CM-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/

/** 公钥 JWK：只接受 P-256 的公开分量，绝不包含私钥 d。 */
export interface ProfilePublicJwk {
  kty: 'EC'
  crv: 'P-256'
  x: string
  y: string
}

/**
 * 规范化后的完整资料载荷（可选字段统一为空字符串）。
 * 客户端签名与服务端验签都使用该结构与固定字段顺序。
 */
export interface ProfilePayload {
  code: string
  displayName: string
  school: string
  major: string
  grade: string
  bio: string
  mode: ProfileMode
}

/** 服务端保存并向客户端返回的公开资料视图。 */
export interface PublicProfile extends ProfilePayload {
  anonId: string
  publicKey: ProfilePublicJwk
  updatedAt: string
}

/** PUT /api/v1/profile 的请求体。 */
export interface ProfileRegistration {
  anonId: string
  publicKey: ProfilePublicJwk
  profile: ProfilePayload
  signature: string
}

/** 固定字段顺序的规范化 JSON（无空白），用于签名载荷。 */
export function canonicalProfileJson(profile: ProfilePayload): string {
  return JSON.stringify({
    code: profile.code,
    displayName: profile.displayName,
    school: profile.school,
    major: profile.major,
    grade: profile.grade,
    bio: profile.bio,
    mode: profile.mode
  })
}

/** 实际参与 ECDSA 签名的 UTF-8 文本：CampusMeshProfile:v1\n + 规范化 JSON。 */
export function profileSigningPayload(profile: ProfilePayload): string {
  return `${PROFILE_SIGNING_CONTEXT}${canonicalProfileJson(profile)}`
}

/**
 * 由 SHA-256 摘要（十六进制，至少 12 位）生成身份特征码。
 * 取摘要前 12 个十六进制字符（48 bit），格式 CM-XXXX-XXXX-XXXX。
 */
export function formatIdentityCode(digestHex: string): string {
  const hex = digestHex.trim().toLowerCase()
  if (!/^[0-9a-f]{12,}$/.test(hex)) {
    throw new Error('INVALID_DIGEST_HEX')
  }
  const part = hex.slice(0, 12).toUpperCase()
  return `CM-${part.slice(0, 4)}-${part.slice(4, 8)}-${part.slice(8, 12)}`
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
  /** 公开资料模式下发布者的身份特征码；匿名模式或历史数据不带此字段 */
  authorCode?: string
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
  /** 公开资料模式下评论者的身份特征码；匿名模式或历史数据不带此字段 */
  authorCode?: string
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
  endTime?: string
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

// ===== 我的日程：课程、活动、提醒与 AI 推荐 =====

export interface PeriodTime {
  period: number
  start: string
  end: string
}

/** 江西师范大学瑶湖/青山湖校区作息时间。 */
export const PERIOD_TIMES: PeriodTime[] = [
  { period: 1, start: '08:00', end: '08:40' },
  { period: 2, start: '08:50', end: '09:30' },
  { period: 3, start: '09:40', end: '10:20' },
  { period: 4, start: '10:30', end: '11:10' },
  { period: 5, start: '11:20', end: '12:00' },
  { period: 6, start: '14:00', end: '14:40' },
  { period: 7, start: '14:50', end: '15:30' },
  { period: 8, start: '15:40', end: '16:20' },
  { period: 9, start: '16:30', end: '17:10' },
  { period: 10, start: '19:00', end: '19:40' },
  { period: 11, start: '19:50', end: '20:30' },
  { period: 12, start: '20:40', end: '21:20' }
]

export const DEFAULT_SEMESTER_START = '2026-08-31'

export interface ScheduleCourse {
  id: string
  title: string
  teacher?: string
  location?: string
  /** 1=星期一 ... 7=星期日 */
  weekday: number
  startPeriod: number
  endPeriod: number
  /** 周次表达式，如 1-18 或 1-8,10-16 */
  weeks: string
  reminderMinutes: number
  createdAt: string
}

export interface ScheduleActivity {
  id: string
  activityId: string
  title: string
  startTime: string
  endTime: string
  location?: string
  categories: string[]
  sourceUrl: string
  reminderMinutes: number
  addedAt: string
}

export interface ScheduleData {
  semesterStart: string
  interests: string[]
  courses: ScheduleCourse[]
  activities: ScheduleActivity[]
}

export interface OcrCourse {
  title: string
  teacher?: string
  location?: string
  weekday: number
  startPeriod: number
  endPeriod: number
  weeks: string
}

export interface ScheduleOcrResponse {
  courses: OcrCourse[]
  rawText: string
  cellsFound: number
  warnings: string[]
}

export interface ScheduleBusySlot {
  start: string
  end: string
}

export interface ScheduleRecommendationRequest {
  interests?: string[]
  busy?: ScheduleBusySlot[]
  candidates?: ActivityItem[]
  excludeIds?: string[]
  limit?: number
}

export interface ScheduleRecommendation {
  activity: ActivityItem
  score: number
  reason: string
}

export interface ScheduleRecommendationResponse {
  recommendations: ScheduleRecommendation[]
  source: 'rules' | 'ai'
  generatedAt: string
}

export interface ScheduleWeeklyPlanRequest {
  weekLabel: string
  courses: ScheduleCourse[]
  activities: ScheduleActivity[]
  interests?: string[]
}

export interface ScheduleWeeklyPlanResponse {
  plan: string
  source: 'rules' | 'ai'
  generatedAt: string
}

// ===== 群聊 / 频道（服务端内存转发，不落库、非端到端加密） =====

export type GroupKind = 'group' | 'channel'
export type GroupRole = 'owner' | 'member'

/** 每个群聊/频道在服务端内存中保留的最近消息条数 */
export const GROUP_HISTORY_LIMIT = 100
export const GROUP_MESSAGE_MAX_LENGTH = 2000
export const GROUP_MAX_MEMBERS = 100
/** 群聊/频道在服务端内存中的存活时间（24 小时） */
export const GROUP_TTL_MS = 24 * 60 * 60 * 1000
export const GROUP_NAME_MAX_LENGTH = 40
export const GROUP_NICKNAME_MAX_LENGTH = 30
export const GROUP_RECALLED_CONTENT = '消息已撤回'

export interface GroupInfo {
  /** 6 位数字群号/频道号 */
  id: string
  name: string
  kind: GroupKind
  /** 创建者的稳定成员 ID；频道中只有该 ID 可以发言 */
  ownerId: string
  /** 4 位数字口令，加入时必填 */
  passcode: string
  memberCount: number
}

export interface GroupMember {
  id: string
  name: string
  role: GroupRole
  /** 当前是否有在线 WebSocket 连接；服务端转发时补充 */
  online?: boolean
}

export interface GroupMessage {
  id: string
  groupId: string
  senderId: string
  senderName: string
  content: string
  createdAt: number
  recalled: boolean
}

export type GroupErrorCode =
  | 'INVALID_MESSAGE'
  | 'INVALID_NAME'
  | 'INVALID_KIND'
  | 'INVALID_OWNER'
  | 'INVALID_MEMBER'
  | 'INVALID_NICKNAME'
  | 'GROUP_NOT_FOUND'
  | 'INVALID_PASSCODE'
  | 'GROUP_EXPIRED'
  | 'GROUP_FULL'
  | 'NOT_IN_GROUP'
  | 'FORBIDDEN'
  | 'MESSAGE_TOO_LONG'
  | 'MESSAGE_NOT_FOUND'
  | 'INTERNAL_ERROR'

export type GroupClientMessage =
  | { type: 'group:create'; name: string; kind: GroupKind; ownerId: string; nickname: string }
  | { type: 'group:join'; groupId: string; passcode: string; memberId: string; nickname: string }
  | { type: 'group:leave'; groupId: string }
  | { type: 'group:message'; groupId: string; content: string }
  | { type: 'group:recall'; groupId: string; messageId: string }

export type GroupServerMessage =
  | { type: 'hello'; peerId: string }
  | { type: 'group:created'; group: GroupInfo; messages: GroupMessage[] }
  | {
      type: 'group:joined'
      group: GroupInfo
      members: GroupMember[]
      messages: GroupMessage[]
      role: GroupRole
    }
  | { type: 'group:members'; groupId: string; members: GroupMember[] }
  | { type: 'group:message'; groupId: string; message: GroupMessage }
  | { type: 'group:recall'; groupId: string; messageId: string }
  | { type: 'error'; code: GroupErrorCode; message: string }
