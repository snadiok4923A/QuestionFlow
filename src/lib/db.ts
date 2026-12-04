import type { Session } from '../types'

/**
 * Minimal IndexedDB wrapper.
 * Stores sessions (metadata + questions + answers) and original document blobs
 * so that a refresh never loses work and the source document can be previewed.
 */

const DB_NAME = 'questionflow'
const DB_VERSION = 1
const SESSION_STORE = 'sessions'
const FILE_STORE = 'files'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(SESSION_STORE)) {
        db.createObjectStore(SESSION_STORE, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(FILE_STORE)) {
        db.createObjectStore(FILE_STORE)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Failed to open local database'))
  })
  return dbPromise
}

function tx<T>(
  store: string,
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(store, mode)
        const request = run(transaction.objectStore(store))
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error ?? new Error('Local database error'))
      }),
  )
}

export async function loadSessions(): Promise<Session[]> {
  const rows = await tx<Session[]>(SESSION_STORE, 'readonly', (s) => s.getAll())
  return (rows ?? []).sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1))
}

export async function saveSessions(sessions: Session[]): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(SESSION_STORE, 'readwrite')
    const store = transaction.objectStore(SESSION_STORE)
    for (const session of sessions) store.put(session)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('Could not save sessions'))
  })
}

export async function deleteSession(id: string): Promise<void> {
  await tx(SESSION_STORE, 'readwrite', (s) => s.delete(id) as unknown as IDBRequest<undefined>)
  await deleteFile(id).catch(() => undefined)
}

export async function saveFile(sessionId: string, blob: Blob): Promise<void> {
  await tx(FILE_STORE, 'readwrite', (s) => s.put(blob, sessionId) as unknown as IDBRequest<undefined>)
}

export async function loadFile(sessionId: string): Promise<Blob | null> {
  const blob = await tx<Blob | undefined>(FILE_STORE, 'readonly', (s) => s.get(sessionId))
  return blob ?? null
}

export async function deleteFile(sessionId: string): Promise<void> {
  await tx(FILE_STORE, 'readwrite', (s) => s.delete(sessionId) as unknown as IDBRequest<undefined>)
}
