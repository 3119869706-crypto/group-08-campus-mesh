import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  GROUP_MESSAGE_MAX_LENGTH,
  GROUP_NAME_MAX_LENGTH,
  GROUP_NICKNAME_MAX_LENGTH,
  type GroupClientMessage,
  type GroupInfo,
  type GroupKind,
  type GroupMember,
  type GroupMessage,
  type GroupRole,
  type GroupServerMessage
} from '@campusmesh/shared'
import {
  applyGroupRecall,
  buildGroupSocketUrl,
  canRecallGroupMessage,
  canSendGroupMessage,
  formatGroupTime,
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
  type GroupConnectionStatus,
  type RecentGroup
} from '../lib/groups/helpers'

/**
 * 群聊 / 频道页面状态机。
 *
 * - 单条 WebSocket 连接复用：create/join/leave/message/recall 都走 /ws/group；
 * - 掉线后指数退避自动重连；若当前仍在某个群聊/频道中，重连后会带着本机
 *   memberId 和群口令自动重新 join，恢复历史与在线状态；
 * - 最近群组、昵称、稳定成员 ID 存在 localStorage；消息本身不落库。
 */

const CONNECTION_LABELS: Record<GroupConnectionStatus, string> = {
  connecting: '连接中…',
  open: '实时连接正常',
  reconnecting: '重连中…',
  closed: '连接已断开'
}

export function useGroupChat() {
  const initialIdentity = loadGroupIdentity()
  const memberId = initialIdentity.memberId
  let savedNickname = initialIdentity.nickname

  const nickname = ref(initialIdentity.nickname)
  const recentGroups = ref<RecentGroup[]>(loadRecentGroups())
  const connection = ref<GroupConnectionStatus>('connecting')
  const group = ref<GroupInfo | null>(null)
  const role = ref<GroupRole | null>(null)
  const members = ref<GroupMember[]>([])
  const messages = ref<GroupMessage[]>([])
  const input = ref('')
  const errorMessage = ref('')
  const pendingAction = ref<'create' | 'join' | ''>('')
  /** WebSocket 已恢复、正在自动重新 group:join 时阻止发送。 */
  const awaitingRejoin = ref(false)

  let ws: WebSocket | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let reconnectAttempt = 0
  let manualClose = false
  let hasConnected = false

  const isOpen = computed(() => connection.value === 'open')
  const connectionLabel = computed(() => CONNECTION_LABELS[connection.value])
  const busy = computed(() => Boolean(pendingAction.value) || awaitingRejoin.value)

  const sendBlockedReason = computed(() => {
    if (!group.value) return ''
    if (!canSendGroupMessage(group.value, role.value, memberId)) {
      return '频道仅管理员可发言'
    }
    if (awaitingRejoin.value) return '正在重新加入群聊/频道…'
    if (connection.value === 'reconnecting') return '连接中断，正在重连…'
    if (connection.value === 'closed') return '连接已断开，请刷新页面重试'
    if (connection.value === 'connecting') return '连接尚未就绪，请稍候…'
    return ''
  })

  const canSend = computed(
    () =>
      Boolean(group.value) &&
      connection.value === 'open' &&
      !awaitingRejoin.value &&
      canSendGroupMessage(group.value, role.value, memberId)
  )

  const ownerLabel = computed(() => (group.value?.kind === 'channel' ? '管理员' : '群主'))
  const codeLabel = computed(() => (group.value?.kind === 'channel' ? '频道号' : '群号'))
  const onlineCount = computed(() => members.value.filter(member => member.online !== false).length)

  function clearReconnectTimer(): void {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  function sendRaw(message: GroupClientMessage): boolean {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false
    ws.send(JSON.stringify(message))
    return true
  }

  function scheduleReconnect(): void {
    if (manualClose) return
    connection.value = 'reconnecting'
    clearReconnectTimer()
    const delay = Math.min(800 * 2 ** reconnectAttempt, 8000)
    reconnectAttempt += 1
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      openSocket()
    }, delay)
  }

  function openSocket(): void {
    if (typeof WebSocket === 'undefined') {
      connection.value = 'closed'
      return
    }
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return
    }
    connection.value = hasConnected ? 'reconnecting' : 'connecting'
    let socket: WebSocket
    try {
      socket = new WebSocket(buildGroupSocketUrl())
    } catch {
      scheduleReconnect()
      return
    }
    ws = socket

    socket.onopen = () => {
      if (ws !== socket) return
      reconnectAttempt = 0
      connection.value = 'open'
      const shouldRejoin = hasConnected && Boolean(group.value)
      hasConnected = true
      if (shouldRejoin && group.value) {
        awaitingRejoin.value = true
        const sent = sendRaw({
          type: 'group:join',
          groupId: group.value.id,
          passcode: group.value.passcode,
          memberId,
          nickname: savedNickname
        })
        if (!sent) {
          awaitingRejoin.value = false
          try {
            socket.close()
          } catch {
            /* onclose 会调度重连 */
          }
        }
      }
    }

    socket.onmessage = (event) => {
      if (ws !== socket) return
      const raw = typeof event.data === 'string' ? event.data : String(event.data)
      const message = parseGroupServerMessage(raw)
      if (message) handleServerMessage(message)
    }

    socket.onclose = () => {
      if (ws !== socket) return
      ws = null
      awaitingRejoin.value = false
      pendingAction.value = ''
      if (manualClose) {
        connection.value = 'closed'
        return
      }
      scheduleReconnect()
    }

    socket.onerror = () => {
      if (ws !== socket) return
      try {
        socket.close()
      } catch {
        /* 等待 onclose 调度重连 */
      }
    }
  }

  function scheduleReconnectNow(): void {
    if (manualClose) return
    if (connection.value === 'open') return
    if (ws && ws.readyState === WebSocket.CONNECTING) return
    clearReconnectTimer()
    openSocket()
  }

  function connect(): void {
    manualClose = false
    clearReconnectTimer()
    reconnectAttempt = 0
    openSocket()
  }

  function closeSocket(): void {
    manualClose = true
    awaitingRejoin.value = false
    pendingAction.value = ''
    clearReconnectTimer()
    const socket = ws
    ws = null
    if (socket) {
      socket.onopen = null
      socket.onmessage = null
      socket.onclose = null
      socket.onerror = null
      try {
        socket.close()
      } catch {
        /* ignore */
      }
    }
    connection.value = 'closed'
  }

  function handleOnline(): void {
    scheduleReconnectNow()
  }

  function rememberActive(
    activeGroup: GroupInfo,
    activeRole: GroupRole,
    history: GroupMessage[]
  ): void {
    const last = history[history.length - 1]
    recentGroups.value = rememberRecentGroup(recentGroups.value, activeGroup, activeRole, {
      lastMessage: last?.content ?? '',
      lastActive: last?.createdAt ?? Date.now()
    })
    saveRecentGroups(recentGroups.value)
  }

  function clearActive(): void {
    group.value = null
    role.value = null
    members.value = []
    messages.value = []
    input.value = ''
    awaitingRejoin.value = false
  }

  function handleServerMessage(message: GroupServerMessage): void {
    switch (message.type) {
      case 'hello':
        return
      case 'group:created': {
        pendingAction.value = ''
        awaitingRejoin.value = false
        errorMessage.value = ''
        group.value = message.group
        role.value = 'owner'
        messages.value = message.messages
        members.value = [
          { id: memberId, name: savedNickname, role: 'owner', online: true }
        ]
        input.value = ''
        rememberActive(message.group, 'owner', message.messages)
        return
      }
      case 'group:joined': {
        pendingAction.value = ''
        awaitingRejoin.value = false
        errorMessage.value = ''
        group.value = message.group
        role.value = message.role
        members.value = message.members
        messages.value = message.messages
        rememberActive(message.group, message.role, message.messages)
        return
      }
      case 'group:members': {
        if (!group.value || group.value.id !== message.groupId) return
        members.value = message.members
        group.value = { ...group.value, memberCount: message.members.length }
        const self = message.members.find(member => member.id === memberId)
        if (self) role.value = self.role
        return
      }
      case 'group:message': {
        if (!group.value || group.value.id !== message.groupId) return
        messages.value = upsertGroupMessage(messages.value, message.message)
        if (role.value) rememberActive(group.value, role.value, messages.value)
        return
      }
      case 'group:recall': {
        if (!group.value || group.value.id !== message.groupId) return
        messages.value = applyGroupRecall(messages.value, message.messageId)
        if (role.value) rememberActive(group.value, role.value, messages.value)
        return
      }
      case 'error': {
        const wasRejoining = awaitingRejoin.value
        pendingAction.value = ''
        awaitingRejoin.value = false
        errorMessage.value = message.message
        const activeInvalid =
          group.value &&
          (message.code === 'GROUP_EXPIRED' ||
            message.code === 'GROUP_NOT_FOUND' ||
            message.code === 'NOT_IN_GROUP')
        if (wasRejoining || activeInvalid) {
          clearActive()
        }
        return
      }
      default:
        return
    }
  }

  function clearError(): void {
    errorMessage.value = ''
  }

  function normalizeNickname(): string | null {
    const clean = nickname.value.trim()
    if (!clean || clean.length > GROUP_NICKNAME_MAX_LENGTH) {
      errorMessage.value = `请填写 1-${GROUP_NICKNAME_MAX_LENGTH} 个字符的昵称`
      return null
    }
    nickname.value = clean
    savedNickname = clean
    saveGroupNickname(clean)
    return clean
  }

  function persistNickname(): void {
    const clean = saveGroupNickname(nickname.value)
    if (clean) {
      nickname.value = clean
      savedNickname = clean
    } else {
      nickname.value = savedNickname
    }
  }

  function detachForSwitch(): void {
    if (!group.value) return
    if (connection.value === 'open') {
      sendRaw({ type: 'group:leave', groupId: group.value.id })
    }
    pendingAction.value = ''
    clearActive()
  }

  function createGroup(name: string, kind: GroupKind): void {
    errorMessage.value = ''
    if (rejoiningGuard()) return
    if (busy.value) return
    const cleanName = name.trim()
    if (!cleanName || cleanName.length > GROUP_NAME_MAX_LENGTH) {
      errorMessage.value = `群名称需为 1-${GROUP_NAME_MAX_LENGTH} 个字符`
      return
    }
    const cleanNickname = normalizeNickname()
    if (!cleanNickname) return
    if (connection.value !== 'open') {
      errorMessage.value = '尚未连接到服务器，请稍候重试'
      return
    }
    detachForSwitch()
    const sent = sendRaw({
      type: 'group:create',
      name: cleanName,
      kind,
      ownerId: memberId,
      nickname: cleanNickname
    })
    if (!sent) {
      errorMessage.value = '连接已断开，创建请求未发送，请重试'
      return
    }
    pendingAction.value = 'create'
  }

  function joinGroup(groupIdInput: string, passcodeInput: string): void {
    errorMessage.value = ''
    if (rejoiningGuard()) return
    if (busy.value) return
    const cleanId = groupIdInput.trim()
    const cleanPasscode = passcodeInput.trim()
    if (!isValidGroupId(cleanId) || !isValidPasscode(cleanPasscode)) {
      errorMessage.value = '请输入 6 位数字群号和 4 位数字口令'
      return
    }
    if (group.value?.id === cleanId) {
      return
    }
    const cleanNickname = normalizeNickname()
    if (!cleanNickname) return
    if (connection.value !== 'open') {
      errorMessage.value = '尚未连接到服务器，请稍候重试'
      return
    }
    detachForSwitch()
    const sent = sendRaw({
      type: 'group:join',
      groupId: cleanId,
      passcode: cleanPasscode,
      memberId,
      nickname: cleanNickname
    })
    if (!sent) {
      errorMessage.value = '连接已断开，加入请求未发送，请重试'
      return
    }
    pendingAction.value = 'join'
  }

  function rejoiningGuard(): boolean {
    if (!awaitingRejoin.value) return false
    errorMessage.value = '正在恢复连接，请稍候重试'
    return true
  }

  function openRecent(entry: RecentGroup): void {
    if (group.value?.id === entry.id) return
    joinGroup(entry.id, entry.passcode)
  }

  function forgetRecent(groupId: string): void {
    recentGroups.value = removeRecentGroup(recentGroups.value, groupId)
    saveRecentGroups(recentGroups.value)
  }

  function leaveGroup(): void {
    if (!group.value) return
    if (awaitingRejoin.value) return
    const leavingId = group.value.id
    if (connection.value === 'open') {
      sendRaw({ type: 'group:leave', groupId: leavingId })
    }
    pendingAction.value = ''
    errorMessage.value = ''
    clearActive()
  }

  function sendMessage(): void {
    if (!group.value || !canSend.value) {
      errorMessage.value = sendBlockedReason.value || '当前无法发送消息'
      return
    }
    const content = input.value.trim()
    if (!content) return
    if (content.length > GROUP_MESSAGE_MAX_LENGTH) {
      errorMessage.value = `消息过长（最多 ${GROUP_MESSAGE_MAX_LENGTH} 字）`
      return
    }
    errorMessage.value = ''
    const sent = sendRaw({
      type: 'group:message',
      groupId: group.value.id,
      content
    })
    if (!sent) {
      errorMessage.value = '连接已断开，消息未发送，请稍后重试'
      return
    }
    input.value = ''
  }

  function recallMessage(messageId: string): void {
    if (!group.value) return
    if (connection.value !== 'open' || awaitingRejoin.value) {
      errorMessage.value = '连接尚未就绪，暂时无法撤回'
      return
    }
    const target = messages.value.find(message => message.id === messageId)
    if (!target || target.recalled) return
    if (!canRecallGroupMessage(target, memberId, group.value.ownerId)) {
      errorMessage.value = '只能撤回自己的消息，或由群主/管理员撤回'
      return
    }
    errorMessage.value = ''
    const sent = sendRaw({
      type: 'group:recall',
      groupId: group.value.id,
      messageId
    })
    if (!sent) {
      errorMessage.value = '连接已断开，撤回请求未发送'
    }
  }

  function canRecall(message: GroupMessage): boolean {
    if (!group.value) return false
    return canRecallGroupMessage(message, memberId, group.value.ownerId)
  }

  onMounted(() => {
    connect()
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline)
    }
  })

  onUnmounted(() => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', handleOnline)
    }
    closeSocket()
  })

  return {
    memberId,
    nickname,
    connection,
    connectionLabel,
    group,
    role,
    members,
    messages,
    recentGroups,
    input,
    errorMessage,
    pendingAction,
    awaitingRejoin,
    isOpen,
    busy,
    canSend,
    sendBlockedReason,
    ownerLabel,
    codeLabel,
    onlineCount,
    formatGroupTime,
    clearError,
    persistNickname,
    createGroup,
    joinGroup,
    openRecent,
    forgetRecent,
    leaveGroup,
    sendMessage,
    recallMessage,
    canRecall
  }
}
