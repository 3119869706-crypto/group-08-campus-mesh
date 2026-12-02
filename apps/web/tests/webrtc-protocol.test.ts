import { describe, expect, it } from 'vitest'
import { buildSignalMessage, nextReconnectDelay, parseSignalMessage } from '../src/lib/webrtc/protocol'

describe('signaling protocol helpers', () => {
  it('builds a message with type and timestamp', () => {
    const msg = buildSignalMessage('room:join', { roomId: '123456', passcode: '1234' })
    expect(msg.type).toBe('room:join')
    expect(msg.roomId).toBe('123456')
    expect(msg.passcode).toBe('1234')
    expect(typeof msg.ts).toBe('number')
  })

  it('parses a valid JSON message and rejects invalid input', () => {
    expect(parseSignalMessage('{"type":"hello","peerId":"a"}')?.peerId).toBe('a')
    expect(parseSignalMessage('not-json')).toBeNull()
    expect(parseSignalMessage('{"noType":1}')).toBeNull()
  })

  it('backoff grows exponentially and is capped', () => {
    const d0 = nextReconnectDelay(0, 1000, 15000)
    const d1 = nextReconnectDelay(1, 1000, 15000)
    const d5 = nextReconnectDelay(5, 1000, 15000)
    expect(d0).toBeGreaterThanOrEqual(1000)
    expect(d1).toBeGreaterThanOrEqual(2000)
    expect(d5).toBeLessThanOrEqual(15000 + 500)
  })

  it('backoff never returns negative', () => {
    for (let i = 0; i < 10; i += 1) {
      expect(nextReconnectDelay(i, 100, 1000)).toBeGreaterThan(0)
    }
  })
})
