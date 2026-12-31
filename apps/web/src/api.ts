import type {
  ActivityListResponse,
  AnonymousIdentity,
  HealthStatus,
  IceConfigResponse,
  LikeResult,
  PagedResult,
  PostSort,
  PostTag,
  ProfileRegistration,
  PublicProfile,
  Report,
  SensitiveResult,
  SummaryRequest,
  SummaryResponse,
  ScheduleOcrResponse,
  ScheduleRecommendationRequest,
  ScheduleRecommendationResponse,
  ScheduleWeeklyPlanRequest,
  ScheduleWeeklyPlanResponse,
  WallComment,
  WallPost
} from '@campusmesh/shared'
import { loadAnonToken } from './lib/profile/store'

const base = import.meta.env.VITE_API_BASE ?? '/api/v1'

export class ApiRequestError extends Error {
  status: number
  data: { code: string; message: string; hits?: SensitiveResult['hits'] }

  constructor(
    status: number,
    data: { code: string; message: string; hits?: SensitiveResult['hits'] }
  ) {
    super(data.message)
    this.name = 'ApiRequestError'
    this.status = status
    this.data = data
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    const method = (init?.method ?? 'GET').toUpperCase()
    // 写请求自动附带本机匿名身份令牌（x-anon-token）。
    // 服务端只在“公开资料模式”的发帖/评论上强制校验；匿名模式与旧接口会忽略该头。
    const token = method === 'GET' || method === 'HEAD' ? '' : loadAnonToken()
    res = await fetch(`${base}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'x-anon-token': token } : {}),
        ...(init?.headers ?? {})
      }
    })
  } catch {
    throw new ApiRequestError(0, { code: 'NETWORK_ERROR', message: '无法连接到服务器，请检查网络' })
  }
  const payload = await res.json().catch(() => null)
  if (!res.ok) {
    throw new ApiRequestError(
      res.status,
      payload ?? { code: 'UNKNOWN', message: `请求失败（${res.status}）` }
    )
  }
  return payload as T
}

export function getHealth(): Promise<HealthStatus> {
  return request<HealthStatus>('/health')
}

export function createIdentity(nickname?: string): Promise<AnonymousIdentity> {
  return request<AnonymousIdentity>('/auth/anonymous', {
    method: 'POST',
    body: JSON.stringify(nickname ? { nickname } : {})
  })
}

// ---------- 个人资料与身份特征码 ----------

/**
 * 注册/更新签名资料（公开资料或匿名模式）。
 * 请求体只包含 anonId、公开 JWK、规范化资料与签名；私钥始终留在本机。
 */
export function saveProfileApi(payload: ProfileRegistration): Promise<PublicProfile> {
  return request<PublicProfile>('/profile', {
    method: 'PUT',
    body: JSON.stringify(payload)
  })
}

/** 读取公开模式资料；匿名模式或不存在时服务端返回 404。 */
export function fetchPublicProfile(anonId: string): Promise<PublicProfile> {
  return request<PublicProfile>(`/profile/${encodeURIComponent(anonId)}`)
}

// ---------- 帖子 #7 ----------

export function fetchPosts(params: {
  page: number
  pageSize: number
  tag?: string
  sort: PostSort
  /** 关键词：匹配正文、作者昵称或分类 */
  q?: string
  /** 仅加载指定帖子（如收藏列表）；调用方负责不超过服务端 100 个的上限 */
  ids?: number[]
  /** 仅加载某个匿名用户发布的帖子 */
  authorAnonId?: string
}): Promise<PagedResult<WallPost>> {
  const q = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize),
    sort: params.sort
  })
  if (params.tag) q.set('tag', params.tag)
  if (params.q) q.set('q', params.q)
  if (params.ids?.length) q.set('ids', params.ids.join(','))
  if (params.authorAnonId) q.set('authorAnonId', params.authorAnonId)
  return request<PagedResult<WallPost>>(`/wall/posts?${q.toString()}`)
}

export function createPostApi(payload: {
  tag: PostTag
  content: string
  image?: string
  anonId: string
}): Promise<WallPost> {
  return request<WallPost>('/wall/posts', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

// ---------- 点赞 #8 ----------

export function likePost(id: number, anonId: string): Promise<LikeResult> {
  return request<LikeResult>(`/wall/posts/${id}/like`, {
    method: 'POST',
    body: JSON.stringify({ anonId })
  })
}

// ---------- 评论 #8 ----------

export function fetchComments(
  postId: number,
  params: { page: number; pageSize: number }
): Promise<PagedResult<WallComment>> {
  const q = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize)
  })
  return request<PagedResult<WallComment>>(`/wall/posts/${postId}/comments?${q.toString()}`)
}

export function postComment(
  postId: number,
  payload: { anonId: string; content: string; parentId?: number | null }
): Promise<WallComment> {
  return request<WallComment>(`/wall/posts/${postId}/comments`, {
    method: 'POST',
    body: JSON.stringify({ parentId: null, ...payload })
  })
}

// ---------- 举报 #9 ----------

export function reportPost(
  postId: number,
  anonId: string,
  reason: string
): Promise<{ report: Report; autoHidden: boolean }> {
  return request(`/wall/posts/${postId}/report`, {
    method: 'POST',
    body: JSON.stringify({ anonId, reason })
  })
}

export function reportComment(
  commentId: number,
  anonId: string,
  reason: string
): Promise<{ report: Report; autoHidden: boolean }> {
  return request(`/wall/comments/${commentId}/report`, {
    method: 'POST',
    body: JSON.stringify({ anonId, reason })
  })
}

// ---------- 敏感词实时检测 #9 ----------

export function checkSensitive(text: string): Promise<SensitiveResult> {
  return request<SensitiveResult>('/moderation/check', {
    method: 'POST',
    body: JSON.stringify({ text })
  })
}

/** Issue #11：获取 WebRTC ICE 配置（STUN / 可选 TURN） */
export function getIceConfig(): Promise<IceConfigResponse> {
  return request<IceConfigResponse>('/webrtc/ice-config')
}

/** Issue #16：二课活动列表（RSS 归一化） */
export function fetchActivitiesApi(q?: string): Promise<ActivityListResponse> {
  const suffix = q ? `?q=${encodeURIComponent(q)}` : ''
  return request<ActivityListResponse>(`/activities${suffix}`)
}

/** Issue #17：生成二课总结（模板降级） */
export function generateSummaryApi(payload: SummaryRequest): Promise<SummaryResponse> {
  return request<SummaryResponse>('/activities/summaries', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

// ---------- 我的日程 ----------

/** 课表截图 OCR；返回可编辑的课程预览，不写入数据库。 */
export function ocrTimetableApi(image: string): Promise<ScheduleOcrResponse> {
  return request<ScheduleOcrResponse>('/schedule/ocr', {
    method: 'POST',
    body: JSON.stringify({ image })
  })
}

/** 根据兴趣与当前空档推荐二课活动；后端 AI 不可用时自动使用规则推荐。 */
export function recommendActivitiesApi(
  payload: ScheduleRecommendationRequest
): Promise<ScheduleRecommendationResponse> {
  return request<ScheduleRecommendationResponse>('/schedule/recommendations', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

/** 生成周计划建议。 */
export function generateWeeklyPlanApi(
  payload: ScheduleWeeklyPlanRequest
): Promise<ScheduleWeeklyPlanResponse> {
  return request<ScheduleWeeklyPlanResponse>('/schedule/weekly-plan', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}
