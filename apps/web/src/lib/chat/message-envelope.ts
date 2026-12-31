import type { ChatMessage } from './chat-types'

/**
 * 私聊 DataChannel 应用层信封（纯逻辑，便于单测）。
 * - text：携带稳定 id 与发送方 ts，双方据此匹配撤回目标；
 * - recall：按目标消息 id 撤回；
 * - 兼容旧版：无法识别为信封的文本按原始消息处理。
 * 仅依赖消息本身的字段，不新增加密或服务端存储。
 */

export const ENVELOPE_VERSION = 1
/** 撤回时限：发送后 2 分钟 */
export const RECALL_WINDOW_MS = 120_000
/** 撤回后统一的占位文案 */
export const RECALLED_TEXT = '消息已撤回'

export interface TextEnvelope {
  v: number
  type: 'text'
  id: string
  ts: number
  text: string
}

export interface RecallEnvelope {
  v: number
  type: 'recall'
  targetId: string
  ts: number
}

export type MessageEnvelope = TextEnvelope | RecallEnvelope

/**
 * 解码结果：
 * - 合法信封带 legacy: false 与 id/ts；
 * - 旧版纯文本 legacy: true，id/ts 为 null，由调用方生成；
 * - recall 携带目标消息 id（targetId）。
 */
export type DecodedEnvelope =
  | { type: 'text'; legacy: false; id: string; ts: number; text: string }
  | { type: 'text'; legacy: true; id: null; ts: null; text: string }
  | { type: 'recall'; targetId: string; ts: number }

/** 编码文本消息信封（使用消息自身的稳定 id 与 ts） */
export function encodeTextEnvelope(message: { id: string; ts: number; text: string }): string {
  const envelope: TextEnvelope = {
    v: ENVELOPE_VERSION,
    type: 'text',
    id: message.id,
    ts: message.ts,
    text: message.text
  }
  return JSON.stringify(envelope)
}

/** 编码撤回信封（按目标消息 id） */
export function encodeRecallEnvelope(message: { targetId: string; ts: number }): string {
  const envelope: RecallEnvelope = {
    v: ENVELOPE_VERSION,
    type: 'recall',
    targetId: message.targetId,
    ts: message.ts
  }
  return JSON.stringify(envelope)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function legacyText(raw: string): DecodedEnvelope {
  return { type: 'text', legacy: true, id: null, ts: null, text: raw }
}

/**
 * 解码 DataChannel 文本。
 * 只有结构完整的 text/recall 信封才会被识别；其余内容（含非法 JSON、
 * 字段缺失或未知 JSON）一律按旧版纯文本返回，避免丢消息。
 */
export function decodeEnvelope(raw: string): DecodedEnvelope | null {
  if (typeof raw !== 'string' || raw.length === 0) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return legacyText(raw)
  }
  if (!isRecord(parsed)) return legacyText(raw)

  if (parsed.type === 'text') {
    if (
      typeof parsed.id === 'string' &&
      parsed.id.length > 0 &&
      isFiniteNumber(parsed.ts) &&
      typeof parsed.text === 'string'
    ) {
      return { type: 'text', legacy: false, id: parsed.id, ts: parsed.ts, text: parsed.text }
    }
    return legacyText(raw)
  }

  if (parsed.type === 'recall') {
    if (typeof parsed.targetId === 'string' && parsed.targetId.length > 0 && isFiniteNumber(parsed.ts)) {
      return { type: 'recall', targetId: parsed.targetId, ts: parsed.ts }
    }
    return legacyText(raw)
  }

  return legacyText(raw)
}

/**
 * 是否允许撤回：自己发送、状态为已送达、未撤回，且距发送时间不超过 2 分钟。
 * 兼容旧 IndexedDB 记录（recalled 字段缺省视为未撤回）。
 */
export function canRecall(message: ChatMessage, now: number = Date.now()): boolean {
  if (!message.self || message.status !== 'sent' || message.recalled) return false
  const elapsed = now - message.ts
  return elapsed >= 0 && elapsed <= RECALL_WINDOW_MS
}
