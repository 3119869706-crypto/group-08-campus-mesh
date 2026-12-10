import { describe, expect, it } from 'vitest'
import { RateLimiter } from '../src/ai/rate-limit'

function setup(limit = 3, windowMs = 60_000) {
  let t = 0
  const limiter = new RateLimiter(limit, windowMs, () => t)
  return {
    limiter,
    advance(ms: number) {
      t += ms
    }
  }
}

describe('RateLimiter', () => {
  it('allows requests below the limit and reports the remaining budget', () => {
    const { limiter } = setup(3)
    expect(limiter.check('u1')).toEqual({ allowed: true, retryAfterMs: 0, remaining: 2 })
    expect(limiter.check('u1').remaining).toBe(1)
    expect(limiter.check('u1').remaining).toBe(0)
  })

  it('blocks the request that exceeds the limit', () => {
    const { limiter } = setup(2)
    limiter.check('u1')
    limiter.check('u1')
    const blocked = limiter.check('u1')
    expect(blocked.allowed).toBe(false)
    expect(blocked.remaining).toBe(0)
    expect(blocked.retryAfterMs).toBeGreaterThan(0)
  })

  it('counts each key separately', () => {
    const { limiter } = setup(1)
    expect(limiter.check('u1').allowed).toBe(true)
    expect(limiter.check('u1').allowed).toBe(false)
    expect(limiter.check('u2').allowed).toBe(true)
  })

  it('starts counting again once the window has passed', () => {
    const { limiter, advance } = setup(1, 1_000)
    expect(limiter.check('u1').allowed).toBe(true)
    expect(limiter.check('u1').allowed).toBe(false)
    advance(1_001)
    expect(limiter.check('u1').allowed).toBe(true)
  })

  it('shrinks retryAfterMs as the window slides forward', () => {
    const { limiter, advance } = setup(1, 1_000)
    limiter.check('u1')
    const first = limiter.check('u1').retryAfterMs
    advance(600)
    const second = limiter.check('u1').retryAfterMs
    expect(second).toBeLessThan(first)
    expect(second).toBeGreaterThan(0)
  })

  it('clears all counters on reset', () => {
    const { limiter } = setup(1)
    limiter.check('u1')
    expect(limiter.check('u1').allowed).toBe(false)
    limiter.reset()
    expect(limiter.check('u1').allowed).toBe(true)
  })
})