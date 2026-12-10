import type { SignalMessage } from '@campusmesh/shared'

/**
 * Issue #11：信令协议纯函数（消息构造/解析、重连退避、WS 地址推导）。
 * 与服务端 apps/server/src/signaling/ws.ts 的事件约定保持一致。
 */

export function buildSignalMessage(type: string, extra: Partial<SignalMessage> = {}): SignalMessage {
  return { type, ts: Date.now(), ...extra }
}

export function parseSignalMessage(raw: string): SignalMessage | null {
  try {
    const obj = JSON.parse(raw) as unknown
    if (obj && typeof obj === 'object' && typeof (obj as SignalMessage).type === 'string') {
      return obj as SignalMessage
    }
    return null
  } catch {
    return null
  }
}

/** 指数退避 + 抖动，避免断线重连风暴；attempt 从 0 开始 */
export function nextReconnectDelay(attempt: number, baseMs = 1000, maxMs = 15000): number {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt))
  const jitter = Math.random() * baseMs * 0.5
  return Math.round(exp + jitter)
}

/** 推导信令 WebSocket 地址；dev 下由 vite proxy 把 /ws 转发到 3000 端口 */
export function buildSignalUrl(): string {
  if (typeof window === 'undefined') return '/ws/signal'
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${window.location.host}/ws/signal`
}

/** 信令事件类型集合（用于 UI 状态判断） */
export const SIGNAL_TYPES = {
  hello: 'hello',
  roomCreated: 'room:created',
  roomJoined: 'room:joined',
  peerJoined: 'room:peer-joined',
  peerLeft: 'room:peer-left',
  roomLeft: 'room:left',
  offer: 'signal:offer',
  answer: 'signal:answer',
  ice: 'signal:ice',
  error: 'error'
} as const
