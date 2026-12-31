import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import type { FastifyInstance } from 'fastify'
import {
  GROUP_MESSAGE_MAX_LENGTH,
  GROUP_RECALLED_CONTENT,
  GROUP_TTL_MS,
  type GroupInfo,
  type GroupMember,
  type GroupMessage
} from '@campusmesh/shared'
import { buildApp } from '../src/app'
import { GroupStore, type GroupStoreOptions } from '../src/groups/store'

type Ok<T extends { ok: boolean }> = Extract<T, { ok: true }>
type Err<T extends { ok: boolean }> = Extract<T, { ok: false }>

function ok<T extends { ok: boolean }>(result: T): Ok<T> {
  if (!result.ok) throw new Error(`expected ok result, got ${JSON.stringify(result)}`)
  return result as Ok<T>
}

function err<T extends { ok: boolean }>(result: T): Err<T> {
  if (result.ok) throw new Error(`expected error result, got ${JSON.stringify(result)}`)
  return result as Err<T>
}

function fixedStore(options: GroupStoreOptions = {}): GroupStore {
  let messageIndex = 0
  return new GroupStore({
    generateGroupId: () => '123456',
    generatePasscode: () => '4321',
    generateMessageId: () => `msg-${++messageIndex}`,
    ...options
  })
}

describe('GroupStore', () => {
  it('creates a group with a 6-digit id, 4-digit passcode and owner member', () => {
    const store = new GroupStore()
    const created = ok(store.create(' 学习互助群 ', 'group', ' owner-1 ', ' 小明 '))

    expect(created.group.id).toMatch(/^\d{6}$/)
    expect(created.group.passcode).toMatch(/^\d{4}$/)
    expect(created.group).toMatchObject({
      name: '学习互助群',
      kind: 'group',
      ownerId: 'owner-1',
      memberCount: 1
    })
    expect(store.get(created.group.id)).toEqual(created.group)
    expect(store.listMembers(created.group.id)).toEqual([
      { id: 'owner-1', name: '小明', role: 'owner' }
    ])
    expect(store.hasMember(created.group.id, 'owner-1')).toBe(true)
    expect(store.hasMember(created.group.id, 'someone-else')).toBe(false)
  })

  it('rejects invalid names, kinds, owner ids and nicknames', () => {
    const store = fixedStore()
    expect(err(store.create('   ', 'group', 'owner', 'name')).code).toBe('INVALID_NAME')
    expect(err(store.create('x'.repeat(41), 'group', 'owner', 'name')).code).toBe('INVALID_NAME')
    expect(
      err(store.create('合并群', 'private' as 'group', 'owner', 'name')).code
    ).toBe('INVALID_KIND')
    expect(err(store.create('合并群', 'group', '   ', 'name')).code).toBe('INVALID_OWNER')
    expect(err(store.create('合并群', 'group', 'owner', '')).code).toBe('INVALID_NICKNAME')
    expect(store.size).toBe(0)
  })

  it('joins with the correct passcode, is idempotent by memberId and enforces capacity', () => {
    const store = fixedStore({ maxMembers: 2 })
    const created = ok(store.create('学习互助群', 'group', 'owner-1', '小明'))
    const { id, passcode } = created.group

    expect(err(store.join(id, '0000', 'member-1', '小红')).code).toBe('INVALID_PASSCODE')
    expect(err(store.join('999999', passcode, 'member-1', '小红')).code).toBe('GROUP_NOT_FOUND')

    const joined = ok(store.join(id, passcode, 'member-1', '小红'))
    expect(joined.role).toBe('member')
    expect(joined.group.memberCount).toBe(2)
    expect(joined.members.map(member => member.id)).toEqual(['owner-1', 'member-1'])
    expect(joined.messages).toEqual([])

    // 成员ID已存在时重复加入不会多算人数，只更新昵称；群主重连后仍是 owner。
    const rejoined = ok(store.join(id, passcode, 'member-1', '小红改名'))
    expect(rejoined.role).toBe('member')
    expect(rejoined.group.memberCount).toBe(2)
    expect(rejoined.members.find(member => member.id === 'member-1')?.name).toBe('小红改名')
    expect(ok(store.join(id, passcode, 'owner-1', '小明')).role).toBe('owner')

    expect(err(store.join(id, passcode, 'member-2', '小刚')).code).toBe('GROUP_FULL')
    expect(store.get(id)?.memberCount).toBe(2)
  })

  it('lets any group member send, trims content and enforces the 2000-char limit', () => {
    const store = fixedStore()
    const created = ok(store.create('学习互助群', 'group', 'owner-1', '小明'))
    const { id, passcode } = created.group
    ok(store.join(id, passcode, 'member-1', '小红'))

    const first = ok(store.addMessage(id, 'owner-1', '  群主通知  '))
    expect(first.message).toMatchObject({
      groupId: id,
      senderId: 'owner-1',
      senderName: '小明',
      content: '群主通知',
      recalled: false
    })
    expect(first.message.id).toBeTruthy()
    expect(typeof first.message.createdAt).toBe('number')

    const second = ok(store.addMessage(id, 'member-1', '收到'))
    expect(second.message.senderName).toBe('小红')

    expect(err(store.addMessage(id, 'stranger', '你好')).code).toBe('NOT_IN_GROUP')
    expect(err(store.addMessage(id, 'member-1', '   ')).code).toBe('INVALID_MESSAGE')
    expect(
      err(
        store.addMessage(id, 'member-1', 'x'.repeat(GROUP_MESSAGE_MAX_LENGTH + 1))
      ).code
    ).toBe('MESSAGE_TOO_LONG')
    const atLimit = ok(
      store.addMessage(id, 'member-1', 'y'.repeat(GROUP_MESSAGE_MAX_LENGTH))
    )
    expect(atLimit.message.content).toHaveLength(GROUP_MESSAGE_MAX_LENGTH)
  })

  it('only lets the channel owner post', () => {
    const store = fixedStore()
    const created = ok(store.create('校园通知', 'channel', 'owner-1', '管理员'))
    const { id, passcode } = created.group
    ok(store.join(id, passcode, 'member-1', '小红'))

    const forbidden = err(store.addMessage(id, 'member-1', '我想发言'))
    expect(forbidden.code).toBe('FORBIDDEN')
    const posted = ok(store.addMessage(id, 'owner-1', '今晚 8 点开会'))
    expect(posted.message.senderId).toBe('owner-1')
    expect(store.listMembers(id)?.map(member => member.name)).toContain('小红')
  })

  it('recalls own messages or any message as owner and keeps a placeholder', () => {
    const store = fixedStore()
    const created = ok(store.create('学习互助群', 'group', 'owner-1', '小明'))
    const { id, passcode } = created.group
    ok(store.join(id, passcode, 'member-1', '小红'))

    const ownerMessage = ok(store.addMessage(id, 'owner-1', '群主通知')).message
    const memberMessage = ok(store.addMessage(id, 'member-1', '要撤回的消息')).message

    expect(err(store.recallMessage(id, memberMessage.id, 'owner-2')).code).toBe('FORBIDDEN')
    expect(err(store.recallMessage(id, 'not-a-message', 'member-1')).code).toBe(
      'MESSAGE_NOT_FOUND'
    )

    const ownRecall = ok(store.recallMessage(id, memberMessage.id, 'member-1'))
    expect(ownRecall.message.recalled).toBe(true)
    expect(ownRecall.message.content).toBe(GROUP_RECALLED_CONTENT)
    expect(ownRecall.message.content).toBe('消息已撤回')
    expect(ownRecall.message.senderId).toBe('member-1')

    // 群主可以撤回其他成员的消息。
    const ownerRecall = ok(store.recallMessage(id, ownerMessage.id, 'owner-1'))
    expect(ownerRecall.message.recalled).toBe(true)
    expect(ownerRecall.message.content).toBe('消息已撤回')

    // 重复撤回保持幂等，撤回占位仍保留在历史里。
    const repeated = ok(store.recallMessage(id, memberMessage.id, 'member-1'))
    expect(repeated.message.content).toBe('消息已撤回')
    expect(store.recentMessages(id)?.map(message => message.content)).toEqual([
      '消息已撤回',
      '消息已撤回'
    ])
  })

  it('lets the channel owner recall and blocks members from recalling', () => {
    const store = fixedStore()
    const created = ok(store.create('校园通知', 'channel', 'owner-1', '管理员'))
    const { id, passcode } = created.group
    ok(store.join(id, passcode, 'member-1', '小红'))
    ok(store.join(id, passcode, 'member-2', '小刚'))

    const message = ok(store.addMessage(id, 'owner-1', '通知')).message
    expect(err(store.recallMessage(id, message.id, 'member-1')).code).toBe('FORBIDDEN')
    expect(err(store.recallMessage(id, message.id, 'member-2')).code).toBe('FORBIDDEN')
    expect(ok(store.recallMessage(id, message.id, 'owner-1')).message.recalled).toBe(true)
  })

  it('keeps the most recent 100 messages and supports a limited history query', () => {
    const store = fixedStore()
    const created = ok(store.create('大群', 'group', 'owner-1', '小明'))
    const { id, passcode } = created.group
    ok(store.join(id, passcode, 'member-1', '小红'))

    for (let index = 1; index <= 105; index += 1) {
      ok(store.addMessage(id, index % 2 ? 'owner-1' : 'member-1', `message-${index}`))
    }

    const history = store.recentMessages(id)
    expect(history).toHaveLength(100)
    expect(history?.[0].content).toBe('message-6')
    expect(history?.[99].content).toBe('message-105')
    expect(store.recentMessages(id, 2)?.map(message => message.content)).toEqual([
      'message-104',
      'message-105'
    ])
    expect(store.recentMessages(id, 0)).toEqual([])

    const joined = ok(store.join(id, passcode, 'member-2', '小刚'))
    expect(joined.messages).toHaveLength(100)
    expect(joined.messages[0].content).toBe('message-6')
  })

  it('removes membership on leave and returns NOT_IN_GROUP for non-members', () => {
    const store = fixedStore()
    const created = ok(store.create('学习互助群', 'group', 'owner-1', '小明'))
    const { id, passcode } = created.group
    ok(store.join(id, passcode, 'member-1', '小红'))

    const left = ok(store.leave(id, 'member-1'))
    expect(left.group.memberCount).toBe(1)
    expect(left.members.map(member => member.id)).toEqual(['owner-1'])
    expect(store.hasMember(id, 'member-1')).toBe(false)
    expect(err(store.leave(id, 'member-1')).code).toBe('NOT_IN_GROUP')

    // 群主退出后群仍按 TTL 保留，ownerId 不变，群主重新加入仍是 owner。
    ok(store.leave(id, 'owner-1'))
    expect(store.get(id)?.memberCount).toBe(0)
    expect(ok(store.join(id, passcode, 'owner-1', '小明')).role).toBe('owner')
  })

  it('expires groups after 24 hours and cleanup removes them', () => {
    let now = 0
    const store = fixedStore({ now: () => now })
    const created = ok(store.create('限时群', 'group', 'owner-1', '小明'))
    const { id, passcode } = created.group

    now = GROUP_TTL_MS - 1
    expect(store.get(id)).toBeDefined()
    now = GROUP_TTL_MS
    expect(store.get(id)).toBeUndefined()
    expect(store.size).toBe(0)
    expect(err(store.join(id, passcode, 'member-1', '小红')).code).toBe('GROUP_NOT_FOUND')

    const next = ok(store.create('下一个限时群', 'group', 'owner-1', '小明'))
    now += GROUP_TTL_MS
    expect(store.cleanup()).toEqual([next.group.id])
    expect(store.size).toBe(0)
    expect(store.cleanup()).toEqual([])
  })

  it('never reuses duplicate group ids or message ids', () => {
    const ids = ['123456', '123456', '654321']
    let idIndex = 0
    const messageIds = ['m-1', 'm-1', 'm-2']
    let messageIndex = 0
    const store = new GroupStore({
      generateGroupId: () => ids[Math.min(idIndex++, ids.length - 1)],
      generatePasscode: () => '4321',
      generateMessageId: () => messageIds[Math.min(messageIndex++, messageIds.length - 1)]
    })

    const first = ok(store.create('一群', 'group', 'owner-1', '小明'))
    const second = ok(store.create('二群', 'group', 'owner-2', '小红'))
    expect(first.group.id).toBe('123456')
    expect(second.group.id).toBe('654321')
    expect(store.size).toBe(2)

    const one = ok(store.addMessage(first.group.id, 'owner-1', '第一条'))
    const two = ok(store.addMessage(first.group.id, 'owner-1', '第二条'))
    expect(one.message.id).toBe('m-1')
    expect(two.message.id).toBe('m-2')
  })

  it('returns copies so callers cannot mutate stored messages or members', () => {
    const store = fixedStore()
    const created = ok(store.create('学习互助群', 'group', 'owner-1', '小明'))
    const { id, passcode } = created.group
    ok(store.join(id, passcode, 'member-1', '小红'))
    const sent = ok(store.addMessage(id, 'member-1', '原文')).message

    const history = store.recentMessages(id)
    if (!history) throw new Error('history missing')
    history[0].content = '被调用方修改'
    expect(store.recentMessages(id)?.[0].content).toBe('原文')

    const members = store.listMembers(id)
    if (!members) throw new Error('members missing')
    const member = members.find(item => item.id === 'member-1')
    if (!member) throw new Error('member missing')
    member.name = '被调用方修改'
    expect(store.listMembers(id)?.find(item => item.id === 'member-1')?.name).toBe('小红')
    expect(sent.content).toBe('原文')
  })
})

// ============ WebSocket /ws/group 集成测试 ============

class TestClient {
  readonly ws: WebSocket
  peerId = ''
  private readonly queue: Array<Record<string, unknown>> = []
  private readonly waiters: Array<{
    type: string
    resolve: (message: Record<string, unknown>) => void
    timer: ReturnType<typeof setTimeout>
  }> = []

  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.ws.on('message', (raw) => {
      const message = JSON.parse(raw.toString()) as Record<string, unknown>
      const index = this.waiters.findIndex(waiter => waiter.type === message.type)
      if (index >= 0) {
        const [waiter] = this.waiters.splice(index, 1)
        clearTimeout(waiter.timer)
        waiter.resolve(message)
      } else {
        this.queue.push(message)
      }
    })
  }

  async opened(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return
    await new Promise<void>((resolve, reject) => {
      this.ws.once('open', () => resolve())
      this.ws.once('error', reject)
    })
  }

  send(message: unknown): void {
    this.ws.send(JSON.stringify(message))
  }

  waitFor(type: string, timeout = 3000): Promise<Record<string, unknown>> {
    const index = this.queue.findIndex(message => message.type === type)
    if (index >= 0) {
      return Promise.resolve(this.queue.splice(index, 1)[0])
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const waiterIndex = this.waiters.findIndex(waiter => waiter.timer === timer)
        if (waiterIndex >= 0) this.waiters.splice(waiterIndex, 1)
        reject(new Error(`timeout waiting for ${type}`))
      }, timeout)
      this.waiters.push({ type, resolve, timer })
    })
  }

  close(): void {
    this.ws.close()
  }
}

function membersOf(message: Record<string, unknown>): GroupMember[] {
  return message.members as GroupMember[]
}

describe('WebSocket /ws/group', () => {
  let app: FastifyInstance
  let url = ''
  const clients: TestClient[] = []

  beforeAll(async () => {
    app = buildApp()
    await app.listen({ port: 0, host: '127.0.0.1' })
    const address = app.server.address()
    if (!address || typeof address === 'string') throw new Error('server did not bind a port')
    url = `ws://127.0.0.1:${address.port}/ws/group`
  })

  afterAll(async () => {
    for (const client of clients) client.close()
    await app.close()
  })

  async function connect(): Promise<TestClient> {
    const client = new TestClient(url)
    clients.push(client)
    await client.opened()
    const hello = await client.waitFor('hello')
    client.peerId = String(hello.peerId)
    return client
  }

  async function createGroup(
    client: TestClient,
    kind: 'group' | 'channel',
    name: string,
    ownerId: string,
    nickname: string
  ): Promise<GroupInfo> {
    client.send({ type: 'group:create', name, kind, ownerId, nickname })
    const created = await client.waitFor('group:created')
    expect(created.messages).toEqual([])
    return created.group as GroupInfo
  }

  async function joinGroup(
    client: TestClient,
    group: GroupInfo,
    memberId: string,
    nickname: string
  ): Promise<Record<string, unknown>> {
    client.send({
      type: 'group:join',
      groupId: group.id,
      passcode: group.passcode,
      memberId,
      nickname
    })
    return client.waitFor('group:joined')
  }

  it(
    'relays group messages and recall, and returns history to late joiners',
    async () => {
      const owner = await connect()
      const member = await connect()
      const group = await createGroup(owner, 'group', '学习互助群', 'owner-1', '群主')

      expect(group.id).toMatch(/^\d{6}$/)
      expect(group.passcode).toMatch(/^\d{4}$/)
      expect(group).toMatchObject({ kind: 'group', ownerId: 'owner-1', memberCount: 1 })

      member.send({
        type: 'group:join',
        groupId: group.id,
        passcode: '0000',
        memberId: 'member-1',
        nickname: '小红'
      })
      const wrongPasscode = await member.waitFor('error')
      expect(wrongPasscode.code).toBe('INVALID_PASSCODE')

      const joined = await joinGroup(member, group, 'member-1', '小红')
      expect(joined.role).toBe('member')
      expect((joined.group as GroupInfo).memberCount).toBe(2)
      expect(membersOf(joined).map(item => item.id)).toEqual(['owner-1', 'member-1'])

      const joinedNotice = await owner.waitFor('group:members')
      expect(membersOf(joinedNotice).find(item => item.id === 'member-1')?.online).toBe(true)

      owner.send({ type: 'group:message', groupId: group.id, content: '置顶通知' })
      const [ownerFirst, memberFirst] = await Promise.all([
        owner.waitFor('group:message'),
        member.waitFor('group:message')
      ])
      const firstMessage = memberFirst.message as GroupMessage
      expect(ownerFirst.groupId).toBe(group.id)
      expect(memberFirst.groupId).toBe(group.id)
      expect(firstMessage).toMatchObject({
        groupId: group.id,
        senderId: 'owner-1',
        senderName: '群主',
        content: '置顶通知',
        recalled: false
      })

      member.send({ type: 'group:message', groupId: group.id, content: '我稍后撤回' })
      const [ownerSecond, memberSecond] = await Promise.all([
        owner.waitFor('group:message'),
        member.waitFor('group:message')
      ])
      const secondMessage = ownerSecond.message as GroupMessage
      expect(memberSecond.groupId).toBe(group.id)
      expect(secondMessage.senderName).toBe('小红')

      member.send({ type: 'group:message', groupId: group.id, content: '这条保留' })
      const [ownerThird, memberThird] = await Promise.all([
        owner.waitFor('group:message'),
        member.waitFor('group:message')
      ])
      const thirdMessage = memberThird.message as GroupMessage
      expect((ownerThird.message as GroupMessage).content).toBe('这条保留')

      // 成员可以撤回自己的消息，所有在线成员都会收到撤回事件。
      member.send({ type: 'group:recall', groupId: group.id, messageId: secondMessage.id })
      const [ownerRecalled, memberRecalled] = await Promise.all([
        owner.waitFor('group:recall'),
        member.waitFor('group:recall')
      ])
      expect(ownerRecalled).toMatchObject({
        groupId: group.id,
        messageId: secondMessage.id
      })
      expect(memberRecalled.messageId).toBe(secondMessage.id)

      // 普通成员不能撤回群主的消息。
      member.send({ type: 'group:recall', groupId: group.id, messageId: firstMessage.id })
      const recallDenied = await member.waitFor('error')
      expect(recallDenied.code).toBe('FORBIDDEN')

      // 后加入的成员通过 join 拿到最近历史，其中包含撤回占位。
      const late = await connect()
      const lateJoined = await joinGroup(late, group, 'member-2', '小刚')
      expect(lateJoined.role).toBe('member')
      const history = lateJoined.messages as GroupMessage[]
      expect(history.map(message => message.content)).toEqual([
        '置顶通知',
        GROUP_RECALLED_CONTENT,
        '这条保留'
      ])
      expect(history[1].recalled).toBe(true)
      expect(history[1].senderId).toBe('member-1')
      expect(membersOf(lateJoined)).toHaveLength(3)

      // 群主可以撤回其他成员的消息。
      owner.send({ type: 'group:recall', groupId: group.id, messageId: thirdMessage.id })
      const recallEvents = await Promise.all([
        owner.waitFor('group:recall'),
        member.waitFor('group:recall'),
        late.waitFor('group:recall')
      ])
      expect(recallEvents.every(event => event.messageId === thirdMessage.id)).toBe(true)
    },
    10000
  )

  it(
    'treats channels as broadcast-only: non-owner members are read-only',
    async () => {
      const owner = await connect()
      const member = await connect()
      const group = await createGroup(owner, 'channel', '校园通知', 'owner-1', '管理员')
      expect(group.kind).toBe('channel')

      const joined = await joinGroup(member, group, 'member-1', '小红')
      expect(joined.role).toBe('member')
      await owner.waitFor('group:members')

      member.send({ type: 'group:message', groupId: group.id, content: '我想发言' })
      const denied = await member.waitFor('error')
      expect(denied.code).toBe('FORBIDDEN')
      expect(String(denied.message)).toContain('频道仅管理员可发言')

      owner.send({ type: 'group:message', groupId: group.id, content: '今晚 8 点开会' })
      const [ownerMessage, memberMessage] = await Promise.all([
        owner.waitFor('group:message'),
        member.waitFor('group:message')
      ])
      const announcement = memberMessage.message as GroupMessage
      expect((ownerMessage.message as GroupMessage).content).toBe('今晚 8 点开会')
      expect(announcement.senderId).toBe('owner-1')
      expect(announcement.content).toBe('今晚 8 点开会')

      member.send({ type: 'group:recall', groupId: group.id, messageId: announcement.id })
      const recallDenied = await member.waitFor('error')
      expect(recallDenied.code).toBe('FORBIDDEN')

      const late = await connect()
      const lateJoined = await joinGroup(late, group, 'member-2', '小刚')
      expect((lateJoined.messages as GroupMessage[]).map(message => message.content)).toEqual([
        '今晚 8 点开会'
      ])
    },
    10000
  )

  it(
    'keeps membership after disconnect, reconnects with the same id, and removes members on leave',
    async () => {
      const owner = await connect()
      const member = await connect()
      const group = await createGroup(owner, 'group', '学习互助群', 'owner-1', '群主')

      await joinGroup(member, group, 'member-1', '小红')
      const firstMembers = await owner.waitFor('group:members')
      expect(membersOf(firstMembers)).toHaveLength(2)

      // 异常断线：成员仍是群成员，但在线状态变为 false。
      member.close()
      const afterDisconnect = await owner.waitFor('group:members')
      const offlineMembers = membersOf(afterDisconnect)
      expect(offlineMembers.map(item => item.id)).toEqual(['owner-1', 'member-1'])
      expect(offlineMembers.find(item => item.id === 'member-1')?.online).toBe(false)

      // 使用本机稳定 memberId 重新加入后恢复在线状态，并保留已有身份。
      const reconnect = await connect()
      const rejoined = await joinGroup(reconnect, group, 'member-1', '小红')
      expect(rejoined.role).toBe('member')
      expect(membersOf(rejoined).map(item => item.id)).toEqual(['owner-1', 'member-1'])
      expect(membersOf(rejoined).every(item => item.online === true)).toBe(true)
      const afterReconnect = await owner.waitFor('group:members')
      expect(
        membersOf(afterReconnect).find(item => item.id === 'member-1')?.online
      ).toBe(true)

      // 主动 group:leave 会真正移除成员，并通知仍在线的群主。
      reconnect.send({ type: 'group:leave', groupId: group.id })
      const afterLeave = await owner.waitFor('group:members')
      const remaining = membersOf(afterLeave)
      expect(remaining.map(item => item.id)).toEqual(['owner-1'])

      reconnect.send({ type: 'group:message', groupId: group.id, content: '我还在吗' })
      const notInGroup = await reconnect.waitFor('error')
      expect(notInGroup.code).toBe('NOT_IN_GROUP')
    },
    10000
  )

  it(
    'returns structured errors for malformed input and oversized messages',
    async () => {
      const client = await connect()

      client.ws.send('not-json')
      expect((await client.waitFor('error')).code).toBe('INVALID_MESSAGE')

      client.send({ type: 'group:message', groupId: '123456', content: '未加入' })
      expect((await client.waitFor('error')).code).toBe('NOT_IN_GROUP')

      client.send({
        type: 'group:create',
        name: '校园通知',
        kind: 'unknown',
        ownerId: 'owner-1',
        nickname: '管理员'
      })
      expect((await client.waitFor('error')).code).toBe('INVALID_KIND')

      const group = await createGroup(client, 'group', '学习互助群', 'owner-1', '群主')
      client.send({
        type: 'group:message',
        groupId: group.id,
        content: 'x'.repeat(GROUP_MESSAGE_MAX_LENGTH + 1)
      })
      const tooLong = await client.waitFor('error')
      expect(tooLong.code).toBe('MESSAGE_TOO_LONG')
      expect(String(tooLong.message)).toContain('2000')

      client.send({ type: 'group:leave', groupId: '000000' })
      expect((await client.waitFor('error')).code).toBe('NOT_IN_GROUP')
    },
    10000
  )
})
