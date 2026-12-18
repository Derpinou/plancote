// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
// Minimal IndexedDB key/value store: the STL bytes and the drawing data outgrow localStorage's ~5 MB.
const DB = 'plancote'
const STORE = 'kv'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE))
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }).finally(() => db.close()) as Promise<T>
}

export const idbGet = <T>(key: string) => run<T | undefined>('readonly', s => s.get(key))
export const idbSet = (key: string, value: unknown) => run('readwrite', s => s.put(value, key))
export const idbClear = () => run('readwrite', s => s.clear())
