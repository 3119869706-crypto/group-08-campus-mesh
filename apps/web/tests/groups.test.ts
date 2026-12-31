import { describe, expect, it } from 'vitest'
import {
  GROUP_RECALLED_CONTENT,
  type GroupInfo,
  type GroupMember,
  type GroupMessage
} from '@campusmesh/shared'
import {
  applyGroupRecall,
  canRecallGroupMessage,
  canSendGroupMessage,
  formatGroupTime,
  GROUP_NICKNAME_KEY,
  GROUP_RECENT_GROUPS_KEY,
  isValidGroupId,
  isValidPasscode,
  loadGroupIdentity,
  loadRecentGroups,
  parseGroupServerMessage,
  rememberRecentGroup,
  removeRecentGroup,
  saveGroupNickname,
  saveRecentGroups,
  upsertGroupMessage,
  type GroupStorage,
  type RecentGroup
} from '../src/lib/groups/helpers'

class MemoryStorage implements GroupStorage {
  private readonly data = new Map<string, string>()

  getItem(key: string): string | null {
    return this.data.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value)
  }

  removeItem(key: string): void {
    this.data.delete(key)
  }
}

function groupInfo(overrides: Partial<GroupInfo> = {}): GroupInfo {
  return {
    id: '123456',
    name: '学习互助群',
    kind: 'group',
    ownerId: 'owner-1',
    passcode: '4321',
    memberCount: 1,
    ...overrides
  }
}

function groupMessage(overrides: Partial<GroupMessage> = {}): GroupMessage {
  return {
    id: 'm-1',
    groupId: '123456',
    senderId: 'member-1',
    senderName: '小红',
    content: '你好',
    createdAt: new Date(2026, 11, 3, 9, 5).getTime(),
    recalled: false,
    ...overrides
  }
}

function member(id: string, role: GroupMember['role'] = 'member', online = true): GroupMember {
  return { id, name: id, role, online }
}

describe('group protocol helpers', () => {
  it('parses valid server messages into the expected runtime shape', () => {
    const message = groupMessage()
    const parsed = parseGroupServerMessage(
      JSON.stringify({ type: 'group:message', groupId: '123456', message, extra: 'dropped' })
    )
    expect(parsed).toEqual({ type: 'group:message', groupId: '123456', message })

    const joined = parseGroupServerMessage(
      JSON.stringify({
        type: 'group:joined',
        group: groupInfo({ kind: 'channel', name: '校园通知' }),
        members: [member('owner-1', 'owner'), member('member-1', 'member', false)],
        messages: [message],
        role: 'member'
      })
    )
    expect(joined?.type).toBe('group:joined')
    if (joined?.type === 'group:joined') {
      expect(joined.group.kind).toBe('channel')
      expect(joined.members).toHaveLength(2)
      expect(joined.messages[0].content).toBe('你好')
      expect(joined.role).toBe('member')
    }

    expect(
      parseGroupServerMessage(
        JSON.stringify({ type: 'error', code: 'INVALID_PASSCODE', message: '群号或口令不正确' })
      )
    ).toEqual({ type: 'error', code: 'INVALID_PASSCODE', message: '群号或口令不正确' })
  })

  it('rejects malformed server messages and unknown types', () => {
    expect(parseGroupServerMessage('not-json')).toBeNull()
    expect(parseGroupServerMessage('{"type":"hello"}')).toBeNull()
    expect(parseGroupServerMessage(JSON.stringify({ type: 'unknown' }))).toBeNull()
    expect(
      parseGroupServerMessage(
        JSON.stringify({
          type: 'group:message',
          groupId: '123456',
          message: { ...groupMessage(), content: 42 }
        })
      )
    ).toBeNull()
    expect(
      parseGroupServerMessage(
        JSON.stringify({ type: 'group:recall', groupId: '123456' })
      )
    ).toBeNull()
    expect(
      parseGroupServerMessage(
        JSON.stringify({ type: 'group:members', groupId: '123456', members: [{ id: 'x' }] })
      )
    ).toBeNull()
  })

  it('appends messages, replaces duplicates by id and keeps the history window', () => {
    const first = groupMessage({ id: 'm-1', content: '第一条' })
    const second = groupMessage({ id: 'm-2', content: '第二条' })
    const updated = groupMessage({ id: 'm-2', content: '第二条已编辑' })
    const third = groupMessage({ id: 'm-3', content: '第三条' })

    const appended = upsertGroupMessage([first], second, 2)
    expect(appended.map(item => item.id)).toEqual(['m-1', 'm-2'])

    const replaced = upsertGroupMessage(appended, updated, 2)
    expect(replaced.map(item => item.content)).toEqual(['第一条', '第二条已编辑'])

    const capped = upsertGroupMessage(replaced, third, 2)
    expect(capped.map(item => item.id)).toEqual(['m-2', 'm-3'])
    expect(capped.some(item => item.id === 'm-2' && item.content === '第二条已编辑')).toBe(true)
  })

  it('applies recall idempotently and keeps the placeholder text', () => {
    const list = [
      groupMessage({ id: 'm-1', senderId: 'member-1' }),
      groupMessage({ id: 'm-2', senderId: 'owner-1' })
    ]
    const recalled = applyGroupRecall(list, 'm-1')
    expect(recalled[0].recalled).toBe(true)
    expect(recalled[0].content).toBe(GROUP_RECALLED_CONTENT)
    expect(recalled[0].content).toBe('消息已撤回')
    expect(list[0].recalled).toBe(false)

    const unchanged = applyGroupRecall(recalled, 'm-1')
    expect(unchanged).toBe(recalled)
  })
})

describe('group permission helpers', () => {
  it('allows everyone in a group but only the owner in a channel', () => {
    const group = groupInfo({ kind: 'group' })
    const channel = groupInfo({ kind: 'channel' })
    expect(canSendGroupMessage(group, 'member', 'member-1')).toBe(true)
    expect(canSendGroupMessage(group, 'owner', 'owner-1')).toBe(true)
    expect(canSendGroupMessage(channel, 'member', 'member-1')).toBe(false)
    expect(canSendGroupMessage(channel, 'owner', 'owner-1')).toBe(true)
    expect(canSendGroupMessage(channel, 'owner', 'member-1')).toBe(false)
    expect(canSendGroupMessage(null, 'owner', 'owner-1')).toBe(false)
    expect(canSendGroupMessage(channel, null, 'owner-1')).toBe(false)
  })

  it('lets authors and the owner recall, but not other members or recalled messages', () => {
    const message = groupMessage({ senderId: 'member-1' })
    expect(canRecallGroupMessage(message, 'member-1', 'owner-1')).toBe(true)
    expect(canRecallGroupMessage(message, 'owner-1', 'owner-1')).toBe(true)
    expect(canRecallGroupMessage(message, 'member-2', 'owner-1')).toBe(false)
    expect(
      canRecallGroupMessage({ senderId: 'member-1', recalled: true }, 'owner-1', 'owner-1')
    ).toBe(false)
  })
})

describe('recent group storage helpers', () => {
  it('remembers groups, keeps them sorted and updates the message preview', () => {
    const first = groupInfo({ id: '111111', name: '一群' })
    const second = groupInfo({ id: '222222', name: '二群', kind: 'channel' })

    let list = rememberRecentGroup([], first, 'owner', {
      lastMessage: '',
      lastActive: 100
    })
    list = rememberRecentGroup(list, second, 'member', {
      lastMessage: '频道通知',
      lastActive: 200
    })
    expect(list.map(item => item.id)).toEqual(['222222', '111111'])
    expect(list[0]).toMatchObject({ role: 'member', lastMessage: '频道通知' })

    list = rememberRecentGroup(list, first, 'owner', {
      lastMessage: '新消息',
      lastActive: 300
    })
    expect(list.map(item => item.id)).toEqual(['111111', '222222'])
    expect(list).toHaveLength(2)
    expect(list[0]).toMatchObject({
      name: '一群',
      kind: 'group',
      passcode: '4321',
      lastMessage: '新消息'
    })
  })

  it('round-trips recent groups through localStorage and drops invalid entries', () => {
    const storage = new MemoryStorage()
    const list: RecentGroup[] = [
      {
        id: '123456',
        name: '学习互助群',
        kind: 'group',
        ownerId: 'owner-1',
        passcode: '4321',
        role: 'owner',
        lastMessage: '你好',
        lastActive: 200
      }
    ]
    saveRecentGroups(list, storage)
    expect(loadRecentGroups(storage)).toEqual(list)

    storage.setItem(GROUP_RECENT_GROUPS_KEY, 'not-json')
    expect(loadRecentGroups(storage)).toEqual([])

    storage.setItem(
      GROUP_RECENT_GROUPS_KEY,
      JSON.stringify([
        { ...list[0] },
        { id: 'bad' },
        null,
        { ...list[0], id: '654321', passcode: 'abc' }
      ])
    )
    expect(loadRecentGroups(storage)).toEqual(list)
  })

  it('caps the recent list, supports removal and survives corrupt JSON', () => {
    const storage = new MemoryStorage()
    let list: RecentGroup[] = []
    for (let index = 0; index < 14; index += 1) {
      list = rememberRecentGroup(list, groupInfo({ id: `${100000 + index}`, name: `群 ${index}` }), 'member', {
        lastMessage: `消息 ${index}`,
        lastActive: index
      })
    }
    expect(list).toHaveLength(12)
    expect(list[0].id).toBe('100013')
    storage.setItem(GROUP_RECENT_GROUPS_KEY, '{broken json')
    expect(loadRecentGroups(storage)).toEqual([])

    const removed = removeRecentGroup(list, '100013')
    expect(removed).toHaveLength(11)
    expect(removed.some(item => item.id === '100013')).toBe(false)
  })
})

describe('local group identity helpers', () => {
  it('creates and reuses a stable memberId and nickname', () => {
    const storage = new MemoryStorage()
    const first = loadGroupIdentity(storage)
    expect(first.memberId).toMatch(/^member_/)
    expect(first.nickname.length).toBeGreaterThan(0)
    expect(storage.getItem(GROUP_NICKNAME_KEY)).toBe(first.nickname)

    const second = loadGroupIdentity(storage)
    expect(second).toEqual(first)

    expect(saveGroupNickname(' 小红 ', storage)).toBe('小红')
    expect(loadGroupIdentity(storage)).toEqual({ memberId: first.memberId, nickname: '小红' })
  })

  it('rejects empty nickname updates and keeps the previous stored value', () => {
    const storage = new MemoryStorage()
    const identity = loadGroupIdentity(storage)
    expect(saveGroupNickname('   ', storage)).toBe('')
    expect(loadGroupIdentity(storage).nickname).toBe(identity.nickname)
  })

  it('validates 6-digit group ids, 4-digit passcodes and formats timestamps', () => {
    expect(isValidGroupId('123456')).toBe(true)
    expect(isValidGroupId('12345')).toBe(false)
    expect(isValidGroupId('12345a')).toBe(false)
    expect(isValidPasscode('1234')).toBe(true)
    expect(isValidPasscode('123')).toBe(false)

    const now = new Date(2026, 11, 3, 12, 0).getTime()
    expect(formatGroupTime(new Date(2026, 11, 3, 9, 5).getTime(), now)).toBe('09:05')
    expect(formatGroupTime(new Date(2026, 0, 2, 8, 0).getTime(), now)).toBe('01-02 08:00')
    expect(formatGroupTime(new Date(2025, 11, 31, 8, 0).getTime(), now)).toBe(
      '2025-12-31 08:00'
    )
  })
})
