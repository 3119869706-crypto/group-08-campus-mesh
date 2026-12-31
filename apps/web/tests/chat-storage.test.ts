import { describe, expect, it } from 'vitest'
import type { ChatMessage, Conversation } from '../src/lib/chat/chat-types'
import {
  formatConvTime,
  pendingMessages,
  previewMessage,
  sortConversations,
  sortMessagesByTs,
  toConversationView,
  upsertConversation
} from '../src/lib/chat/storage-utils'

function msg(partial: Partial<ChatMessage>): ChatMessage {
  return { id: 'm', conversationId: '123456', self: true, text: 'x', ts: 1, status: 'sent', ...partial }
}

describe('chat storage utils', () => {
  it('previewMessage collapses whitespace and truncates', () => {
    expect(previewMessage('a\nb  c')).toBe('a b c')
    expect(previewMessage('123456789012345678901234567890', 10)).toBe('1234567890…')
    expect(previewMessage('短')).toBe('短')
  })

  it('sortMessagesByTs returns ascending copy without mutating', () => {
    const input = [msg({ id: 'a', ts: 3 }), msg({ id: 'b', ts: 1 }), msg({ id: 'c', ts: 2 })]
    const sorted = sortMessagesByTs(input)
    expect(sorted.map(m => m.id)).toEqual(['b', 'c', 'a'])
    expect(input.map(m => m.id)).toEqual(['a', 'b', 'c'])
  })

  it('pendingMessages keeps failed and sending only', () => {
    const list = [
      msg({ id: '1', status: 'sent' }),
      msg({ id: '2', status: 'failed' }),
      msg({ id: '3', status: 'sending' })
    ]
    expect(pendingMessages(list).map(m => m.id)).toEqual(['2', '3'])
  })

  it('pendingMessages skips recalled messages so they never resend', () => {
    const list = [
      msg({ id: '1', status: 'failed' }),
      msg({ id: '2', status: 'sending', recalled: true }),
      msg({ id: '3', status: 'failed', recalled: true })
    ]
    expect(pendingMessages(list).map(m => m.id)).toEqual(['1'])
  })

  it('formatConvTime shows HH:MM today, MM-DD this year, YYYY-MM-DD earlier', () => {
    const now = new Date(2026, 11, 3, 15, 30).getTime()
    const today = new Date(2026, 11, 3, 9, 5).getTime()
    const thisYear = new Date(2026, 0, 2, 8, 0).getTime()
    const lastYear = new Date(2025, 11, 31, 8, 0).getTime()
    expect(formatConvTime(today, now)).toBe('09:05')
    expect(formatConvTime(thisYear, now)).toBe('01-02')
    expect(formatConvTime(lastYear, now)).toBe('2025-12-31')
  })

  it('sortConversations orders by lastActive desc', () => {
    const a: Conversation = { id: 'a', passcode: '', peerId: '', lastMessage: '', lastActive: 100, connection: 'offline', createdAt: 1 }
    const b: Conversation = { id: 'b', passcode: '', peerId: '', lastMessage: '', lastActive: 300, connection: 'offline', createdAt: 1 }
    expect(sortConversations([a, b]).map(c => c.id)).toEqual(['b', 'a'])
  })

  it('toConversationView derives preview and time label', () => {
    const conv: Conversation = {
      id: '123456', passcode: '1234', peerId: 'p', lastMessage: '你好\n世界',
      lastActive: new Date(2026, 11, 3, 10, 0).getTime(), connection: 'direct', createdAt: 1
    }
    const view = toConversationView(conv, new Date(2026, 11, 3, 12, 0).getTime())
    expect(view.preview).toBe('你好 世界')
    expect(view.timeLabel).toBe('10:00')
  })

  it('upsertConversation merges previous fields and keeps id', () => {
    const prev: Conversation = { id: '123456', passcode: '1234', peerId: 'old', lastMessage: 'old', lastActive: 1, connection: 'connecting', createdAt: 10 }
    const next = upsertConversation(prev, { id: '123456', peerId: 'new', lastMessage: 'new' })
    expect(next.id).toBe('123456')
    expect(next.passcode).toBe('1234')
    expect(next.peerId).toBe('new')
    expect(next.lastMessage).toBe('new')
    expect(next.createdAt).toBe(10)
    expect(next.lastActive).toBeGreaterThan(1)
  })
})
