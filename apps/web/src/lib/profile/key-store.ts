import type { ProfileKeyPair } from './crypto'

/**
 * 资料私钥的 IndexedDB 持久化。
 *
 * CryptoKey 可以被结构化克隆（包含 extractable=false 的私钥），因此直接存入
 * IndexedDB，而不是导出成可被脚本读取的文本。独立数据库避免与聊天记录库的版本升级耦合。
 * 该模块不做单元测试（Node 无 IndexedDB），页面中通过 try/catch 处理不可用/配额失败。
 */

export interface StoredProfileKeyPair extends ProfileKeyPair {
  anonId: string
}

interface KeyRecord {
  anonId: string
  publicKey: CryptoKey
  privateKey: CryptoKey
  createdAt: number
}

const DB_NAME = 'campusmesh-profile'
const DB_VERSION = 1
const STORE_NAME = 'keys'
const RECORD_KEY = 'profile-keypair'

let databasePromise: Promise<IDBDatabase> | null = null

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('INDEXEDDB_UNAVAILABLE'))
  }
  if (databasePromise) return databasePromise
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      databasePromise = null
      reject(request.error ?? new Error('INDEXEDDB_OPEN_FAILED'))
    }
    request.onblocked = () => {
      databasePromise = null
      reject(new Error('INDEXEDDB_BLOCKED'))
    }
  })
  return databasePromise
}

function isCryptoKey(value: unknown): value is CryptoKey {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    'algorithm' in value &&
    'usages' in value &&
    'extractable' in value
  )
}

async function readRecord(): Promise<unknown> {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const request = tx.objectStore(STORE_NAME).get(RECORD_KEY)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('INDEXEDDB_READ_FAILED'))
  })
}

async function writeRecord(record: KeyRecord): Promise<void> {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put(record, RECORD_KEY)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('INDEXEDDB_WRITE_FAILED'))
    tx.onabort = () => reject(tx.error ?? new Error('INDEXEDDB_WRITE_ABORTED'))
  })
}

/** 读取本机资料密钥对；不存在时返回 null，IndexedDB 不可用/读写失败时抛错。 */
export async function loadProfileKeyPair(): Promise<StoredProfileKeyPair | null> {
  const record = await readRecord()
  if (typeof record !== 'object' || record === null) return null
  const candidate = record as Partial<KeyRecord>
  if (
    typeof candidate.anonId !== 'string' ||
    !isCryptoKey(candidate.publicKey) ||
    !isCryptoKey(candidate.privateKey)
  ) {
    return null
  }
  return {
    anonId: candidate.anonId,
    publicKey: candidate.publicKey,
    privateKey: candidate.privateKey
  }
}

/**
 * 保存资料密钥对（与 anonId 绑定）。
 * 私钥以不可导出的 CryptoKey 形式交给 IndexedDB 结构化克隆，永不经过 localStorage 或网络。
 */
export async function saveProfileKeyPair(anonId: string, pair: ProfileKeyPair): Promise<void> {
  await writeRecord({
    anonId,
    publicKey: pair.publicKey,
    privateKey: pair.privateKey,
    createdAt: Date.now()
  })
}

export async function clearProfileKeyPair(): Promise<void> {
  const db = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).delete(RECORD_KEY)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('INDEXEDDB_DELETE_FAILED'))
    tx.onabort = () => reject(tx.error ?? new Error('INDEXEDDB_DELETE_ABORTED'))
  })
}
