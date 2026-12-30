import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { useNow } from '../src/composables/useNow'

describe('useNow', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('starts with the current time', () => {
    vi.setSystemTime(1_000_000)
    const scope = effectScope()
    const now = scope.run(() => useNow(1000))!
    expect(now.value).toBe(1_000_000)
    scope.stop()
  })

  it('updates the value on each interval', () => {
    vi.setSystemTime(0)
    const scope = effectScope()
    const now = scope.run(() => useNow(1000))!

    // 推进假时钟会触发一次 interval，回调读取的就是推进后的当前时间
    vi.advanceTimersByTime(1000)
    expect(now.value).toBe(1000)

    vi.advanceTimersByTime(1000)
    expect(now.value).toBe(2000)
    scope.stop()
  })

  it('clears the interval when the scope is disposed', () => {
    const scope = effectScope()
    scope.run(() => useNow(1000))
    expect(vi.getTimerCount()).toBe(1)
    scope.stop()
    expect(vi.getTimerCount()).toBe(0)
  })
})
