import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../src/lib/chat/chat-types'
import {
  canRecall,
  decodeEnvelope,
  encodeRecallEnvelope,
  encodeTextEnvelope,
  RECALL_WINDOW_MS
} from '../src/lib/chat/message-envelope'

function msg(partial: Partial<ChatMessage> = {}): ChatMessage {
  return { id: 'm1', conversationId: '123456', self: true, text: 'hi', ts: 1000, status: 'sent', ...partial }
}

describe('message envelope', () => {
  it('round-trips a text envelope with stable id and ts', () => {
    const wire = encodeTextEnvelope({ id: 'm-1', ts: 1700000000000, text: '你好\n世界' })
    expect(JSON.parse(wire)).toMatchObject({ v: 1, type: 'text', id: 'm-1', ts: 1700000000000 })
    expect(decodeEnvelope(wire)).toEqual({
      type: 'text',
      legacy: false,
      id: 'm-1',
      ts: 1700000000000,
      text: '你好\n世界'
    })
  })

  it('round-trips a recall envelope by message id', () => {
    const wire = encodeRecallEnvelope({ targetId: 'm-1', ts: 1700000001000 })
    expect(decodeEnvelope(wire)).toEqual({ type: 'recall', targetId: 'm-1', ts: 1700000001000 })
  })

  it('decodes legacy plain text without an envelope', () => {
    expect(decodeEnvelope('hello world')).toEqual({
      type: 'text',
      legacy: true,
      id: null,
      ts: null,
      text: 'hello world'
    })
    expect(decodeEnvelope('{"text":"not an envelope"}')).toMatchObject({
      type: 'text',
      legacy: true,
      text: '{"text":"not an envelope"}'
    })
    expect(decodeEnvelope('{broken')).toEqual({ type: 'text', legacy: true, id: null, ts: null, text: '{broken' })
  })

  it('falls back to legacy for malformed envelopes', () => {
    expect(decodeEnvelope('{"type":"recall","ts":1}')).toMatchObject({ type: 'text', legacy: true })
    expect(decodeEnvelope('{"type":"text","id":"","ts":1,"text":"x"}')).toMatchObject({ type: 'text', legacy: true })
    expect(decodeEnvelope('{"type":"text","id":"m1","ts":"bad","text":"x"}')).toMatchObject({
      type: 'text',
      legacy: true
    })
    expect(decodeEnvelope('{"type":"unknown","ts":1}')).toMatchObject({ type: 'text', legacy: true })
    expect(decodeEnvelope('')).toBeNull()
  })

  it('keeps non-object JSON values as legacy text', () => {
    for (const raw of ['123', 'null', '["text"]', '"plain"']) {
      expect(decodeEnvelope(raw)).toMatchObject({ type: 'text', legacy: true, text: raw })
    }
  })
})

describe('canRecall', () => {
  const now = 10_000_000

  it('allows own sent message within the 2 minute window', () => {
    expect(canRecall(msg({ ts: now }), now)).toBe(true)
    expect(canRecall(msg({ ts: now - RECALL_WINDOW_MS }), now)).toBe(true)
    expect(canRecall(msg({ ts: now - RECALL_WINDOW_MS - 1 }), now)).toBe(false)
  })

  it('rejects peer, non-sent, recalled, and future-timestamped messages', () => {
    expect(canRecall(msg({ self: false }), now)).toBe(false)
    expect(canRecall(msg({ status: 'sending' }), now)).toBe(false)
    expect(canRecall(msg({ status: 'failed' }), now)).toBe(false)
    expect(canRecall(msg({ recalled: true }), now)).toBe(false)
    expect(canRecall(msg({ ts: now + 1 }), now)).toBe(false)
  })

  it('treats legacy records without recalled flag as eligible', () => {
    const legacy = msg({ ts: now - 1000 })
    expect('recalled' in legacy).toBe(false)
    expect(canRecall(legacy, now)).toBe(true)
  })
})
