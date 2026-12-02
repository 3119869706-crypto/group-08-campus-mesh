import type { ChatMessage, Conversation } from './chat-types'

/**
 * Issue #12：IndexedDB 本地持久层。
 * - messages：按 conversationId（房间号）索引，刷新后历史消息不丢。
 * - conversations：会话列表（房号、口令、对端、最后消息、时间、连接状态）。
 * 浏览器环境专用；node/vitest 下不直接调用，纯逻辑见 storage-utils.ts。
 */

const DB_NAME = 'campusmesh'
const DB_VERSION = 2
const MSG_STORE = 'messages'
const CONV_STORE = 'conversations'

let dbPromise: Promise<IDBDatabase> | null = null

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(MSG_STORE)) {
        const store = db.createObjectStore(MSG_STORE, { keyPath: 'id' })
        store.createIndex('by_conversation', 'conversationId', { unique: false })
      }
      if (!db.objectStoreNames.contains(CONV_STORE)) {
        db.createObjectStore(CONV_STORE, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}

function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDB().then(
    db =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode)
        const req = run(tx.objectStore(storeName))
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
  )
}

/* ---------------- messages ---------------- */

export function getMessages(conversationId: string): Promise<ChatMessage[]> {
  return openDB().then(
    db =>
      new Promise<ChatMessage[]>((resolve, reject) => {
        const tx = db.transaction(MSG_STORE, 'readonly')
        const idx = tx.objectStore(MSG_STORE).index('by_conversation')
        const req = idx.getAll(IDBKeyRange.only(conversationId))
        req.onsuccess = () => {
          const list = (req.result as ChatMessage[]).sort((a, b) => a.ts - b.ts)
          resolve(list)
        }
        req.onerror = () => reject(req.error)
      })
  )
}

export function putMessage(message: ChatMessage): Promise<IDBValidKey> {
  return withStore(MSG_STORE, 'readwrite', store => store.put(message))
}

export function putMessages(messages: ChatMessage[]): Promise<void> {
  return openDB().then(
    db =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(MSG_STORE, 'readwrite')
        const store = tx.objectStore(MSG_STORE)
        messages.forEach(m => store.put(m))
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
  )
}

/* ---------------- conversations ---------------- */

export function getAllConversations(): Promise<Conversation[]> {
  return withStore(CONV_STORE, 'readonly', store => store.getAll() as IDBRequest<Conversation[]>)
}

export function putConversation(conversation: Conversation): Promise<IDBValidKey> {
  return withStore(CONV_STORE, 'readwrite', store => store.put(conversation))
}

export function getConversation(id: string): Promise<Conversation | undefined> {
  return withStore(CONV_STORE, 'readonly', store => store.get(id) as IDBRequest<Conversation | undefined>)
}

export function deleteConversation(id: string): Promise<void> {
  return openDB().then(
    db =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction([CONV_STORE, MSG_STORE], 'readwrite')
        tx.objectStore(CONV_STORE).delete(id)
        const msgIdx = tx.objectStore(MSG_STORE).index('by_conversation')
        const cursorReq = msgIdx.openCursor(IDBKeyRange.only(id))
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result
          if (cursor) {
            cursor.delete()
            cursor.continue()
          }
        }
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
  )
}
