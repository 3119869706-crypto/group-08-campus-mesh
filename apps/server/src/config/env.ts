/**
 * 服务端环境配置（Issue #13）。
 * 关键安全约束：LLM_API_KEY 只在服务端读取，绝不进入前端 bundle 或 packages/shared。
 */

export interface AiConfig {
  /** OpenAI 兼容接口根地址，例如 https://api.deepseek.com/v1 */
  baseUrl: string
  apiKey: string
  model: string
  /** 整次请求超时（毫秒） */
  timeoutMs: number
  /** 首个 token 超时（毫秒），用于满足“首 token ≤ 3 秒”的体验目标 */
  firstTokenTimeoutMs: number
  /** 每个用户/IP 每分钟最大请求数 */
  rateLimitPerMin: number
  /** 是否已配置可用密钥（未配置时 AI 路由返回 503，普通聊天不受影响） */
  enabled: boolean
  /**
   * OpenCode Go 兼容端点需要稳定的会话标识，服务端通过
   * x-opencode-session 请求头传递；其他 OpenAI 兼容服务可留空。
   */
  sessionId?: string
}

function toPositiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}

export function loadAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
  const apiKey = (env.LLM_API_KEY ?? '').trim()
  const baseUrl = (env.LLM_BASE_URL ?? 'https://api.example.com/v1').trim().replace(/\/+$/, '')
  const model = (env.LLM_MODEL ?? 'gpt-4o-mini').trim()
  const sessionId =
    (env.LLM_SESSION_ID ?? '').trim() ||
    (baseUrl.includes('opencode.ai') ? 'ses_campusmesh' : '')
  const timeoutMs = toPositiveInt(env.LLM_TIMEOUT_MS, 30_000)
  const firstTokenTimeoutMs = toPositiveInt(env.LLM_FIRST_TOKEN_TIMEOUT_MS, 8_000)
  const rateLimitPerMin = toPositiveInt(env.AI_RATE_LIMIT_PER_MIN, 10)

  // 占位符密钥视为未配置，避免本地误启动后把请求发到 example.com
  const isPlaceholder = !apiKey || apiKey.startsWith('sk-replace') || apiKey === 'change-me'

  return {
    baseUrl,
    apiKey,
    model,
    timeoutMs,
    firstTokenTimeoutMs,
    rateLimitPerMin,
    enabled: !isPlaceholder,
    ...(sessionId ? { sessionId } : {})
  }
}
