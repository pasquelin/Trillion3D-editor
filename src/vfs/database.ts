/**
 * The editor's browser database (IndexedDB `trillion3d-editor`): the list of known projects with
 * the folder handles that reopen them, and the editor's preferences. Project FILES never live
 * here; they live in OPFS or in the user's folder (`handleFs.ts`).
 */

const NAME = 'trillion3d-editor'
const VERSION = 1
export const STORES = { projects: 'projects', settings: 'settings' } satisfies Record<
  string,
  string
>
type StoreName = (typeof STORES)[keyof typeof STORES]

let opening: Promise<IDBDatabase> | null = null

function database(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORES.projects))
        db.createObjectStore(STORES.projects, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(STORES.settings)) db.createObjectStore(STORES.settings)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB refused to open'))
  })
  return opening
}

function settle<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
  })
}

async function store(name: StoreName, mode: IDBTransactionMode): Promise<IDBObjectStore> {
  return (await database()).transaction(name, mode).objectStore(name)
}

export async function dbAll<T>(name: StoreName): Promise<T[]> {
  return settle((await store(name, 'readonly')).getAll()) as Promise<T[]>
}

export async function dbGet<T>(name: StoreName, key: string): Promise<T | undefined> {
  return settle((await store(name, 'readonly')).get(key)) as Promise<T | undefined>
}

export async function dbPut(name: StoreName, value: unknown, key?: string): Promise<void> {
  await settle((await store(name, 'readwrite')).put(value, key))
}

/**
 * Reads `key` and writes what `edit` makes of it in ONE transaction: two tabs editing the same
 * key take turns instead of writing over each other. `edit` runs synchronously (a transaction
 * closes at its first await); a throw aborts the write and rejects with what was thrown.
 */
export async function dbUpdate<T>(
  name: StoreName,
  key: string,
  edit: (stored: unknown) => T,
): Promise<T> {
  const transaction = (await database()).transaction(name, 'readwrite')
  const objects = transaction.objectStore(name)
  return await new Promise((resolve, reject) => {
    let written: { value: T } | null = null
    const read = objects.get(key)
    read.onsuccess = () => {
      try {
        written = { value: edit(read.result) }
        objects.put(written.value, key)
      } catch (error) {
        reject(error)
        transaction.abort()
      }
    }
    transaction.oncomplete = () => {
      if (written) resolve(written.value)
    }
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB update failed'))
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB update aborted'))
  })
}

export async function dbDelete(name: StoreName, key: string): Promise<void> {
  await settle((await store(name, 'readwrite')).delete(key))
}
