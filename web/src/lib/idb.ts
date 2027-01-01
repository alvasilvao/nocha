import { spaceKey } from '#/lib/space'
// A one-store IndexedDB database, opened for each request and closed after (lib/outbox.ts,
// lib/voice-queue.ts). Browser only.

/** `run(mode, fn)`: runs one request on store `store` of database `db` and returns its result. */
export function idbStore(db: string, store: string) {
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(spaceKey(db), 1)
      req.onupgradeneeded = () => req.result.createObjectStore(store, { keyPath: 'id', autoIncrement: true })
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  return async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const conn = await open()
    try {
      return await new Promise<T>((resolve, reject) => {
        const req = fn(conn.transaction(store, mode).objectStore(store))
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
    } finally {
      conn.close()
    }
  }
}
