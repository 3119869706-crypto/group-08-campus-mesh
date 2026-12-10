import type { AnonymousIdentity } from '@campusmesh/shared'
import { createIdentity } from './api'

const STORAGE_KEY = 'campusmesh.identity.v1'

interface StoredIdentity extends AnonymousIdentity {
  createdAt: number
}

function defaultStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function loadIdentity(store: Storage | null = defaultStorage()): AnonymousIdentity | null {
  if (!store) return null
  try {
    const raw = store.getItem(STORAGE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as Partial<StoredIdentity>
    if (
      typeof data.anonId !== 'string' ||
      typeof data.nickname !== 'string' ||
      typeof data.token !== 'string' ||
      typeof data.expiresIn !== 'number' ||
      typeof data.createdAt !== 'number'
    ) {
      return null
    }
    if (Date.now() - data.createdAt >= data.expiresIn * 1000) {
      store.removeItem(STORAGE_KEY)
      return null
    }
    return {
      anonId: data.anonId,
      nickname: data.nickname,
      token: data.token,
      expiresIn: data.expiresIn
    }
  } catch {
    return null
  }
}

export function saveIdentity(
  identity: AnonymousIdentity,
  store: Storage | null = defaultStorage()
): boolean {
  if (!store) return false
  try {
    const stored: StoredIdentity = { ...identity, createdAt: Date.now() }
    store.setItem(STORAGE_KEY, JSON.stringify(stored))
    return true
  } catch {
    console.warn('匿名身份未能写入本地存储，刷新后可能丢失')
    return false
  }
}

export function clearIdentity(store: Storage | null = defaultStorage()): void {
  if (!store) return
  try {
    store.removeItem(STORAGE_KEY)
  } catch {
    // 清理失败不阻断页面，下一次 load 会按损坏数据重新创建
  }
}

export async function ensureIdentity(
  create: () => Promise<AnonymousIdentity> = createIdentity,
  store: Storage | null = defaultStorage()
): Promise<AnonymousIdentity> {
  const existing = loadIdentity(store)
  if (existing) return existing
  const identity = await create()
  saveIdentity(identity, store)
  return identity
}

export async function resetIdentity(
  create: () => Promise<AnonymousIdentity> = createIdentity,
  store: Storage | null = defaultStorage()
): Promise<AnonymousIdentity> {
  // 先创建成功，再覆盖旧值；创建失败时旧身份仍保留在本地
  const next = await create()
  saveIdentity(next, store)
  return next
}
