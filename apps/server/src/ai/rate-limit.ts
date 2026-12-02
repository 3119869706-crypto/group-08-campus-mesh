/**
 * 轻量固定窗口限流器（Issue #13：超时限流与错误降级）。
 * 课程项目用进程内 Map 即可；多实例部署时替换为 Redis 实现，接口保持不变。
 */

export interface RateLimitResult {
  allowed: boolean
  /** 被限流时建议的重试等待毫秒数 */
  retryAfterMs: number
  remaining: number
}

export class RateLimiter {
  private readonly hits = new Map<string, number[]>()

  constructor(
    private readonly limit: number,
    private readonly windowMs: number = 60_000,
    private readonly now: () => number = () => Date.now()
  ) {}

  check(key: string): RateLimitResult {
    const t = this.now()
    const windowStart = t - this.windowMs
    const list = (this.hits.get(key) ?? []).filter((ts) => ts > windowStart)

    if (list.length >= this.limit) {
      const oldest = list[0] ?? t
      const retryAfterMs = Math.max(1, this.windowMs - (t - oldest))
      this.hits.set(key, list)
      return { allowed: false, retryAfterMs, remaining: 0 }
    }

    list.push(t)
    this.hits.set(key, list)
    return { allowed: true, retryAfterMs: 0, remaining: this.limit - list.length }
  }

  /** 测试/重置用 */
  reset(): void {
    this.hits.clear()
  }
}
