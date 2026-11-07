import {
  basename,
  joinPath,
  normalizePath,
  type FileEntry,
  type FileSystem,
  type StorageKind,
} from './types'

/**
 * A file system over a `FileSystemDirectoryHandle`: the browser's private storage (OPFS) and a
 * folder the user picked (File System Access API) speak the same handle API, so one
 * implementation serves both.
 */
export function handleFileSystem(
  root: FileSystemDirectoryHandle,
  storage: StorageKind,
): FileSystem {
  const folder = async (path: string, create: boolean): Promise<FileSystemDirectoryHandle> => {
    let current = root
    for (const part of normalizePath(path).split('/').filter(Boolean))
      current = await current.getDirectoryHandle(part, { create })
    return current
  }

  const parentAndName = (path: string): [string, string] => {
    const clean = normalizePath(path)
    const name = basename(clean)
    if (!name) throw new Error('The project root is not a file')
    return [clean.slice(0, -name.length).replace(/\/$/, ''), name]
  }

  const entryOf = async (dir: string, handle: FileSystemHandle): Promise<FileEntry> => {
    const path = joinPath(dir, handle.name)
    if (handle.kind === 'directory')
      return { path, name: handle.name, kind: 'folder', size: 0, modified: 0 }
    const file = await (handle as FileSystemFileHandle).getFile() // kind is 'file' here
    return { path, name: handle.name, kind: 'file', size: file.size, modified: file.lastModified }
  }

  return {
    storage,
    async list(dir) {
      const handle = await folder(dir, false)
      const children: FileSystemHandle[] = []
      for await (const child of handle.values()) children.push(child)
      // Each file's size and date is a `getFile()` of its own: asked all at once, not in turn. A
      // file written or removed while the folder is read can be gone by its `getFile()`: it is
      // left out of this listing rather than failing it, as the next one will say what is there.
      const entries = await Promise.all(
        children.map(child => entryOf(normalizePath(dir), child).catch(goneOrThrow)),
      )
      return entries.filter(entry => entry !== null).sort(byFolderThenName)
    },
    async stat(path) {
      const clean = normalizePath(path)
      if (!clean) return { path: '', name: '', kind: 'folder', size: 0, modified: 0 }
      const [dir, name] = parentAndName(clean)
      let child: FileSystemHandle
      try {
        const parent = await folder(dir, false)
        // Asked by name rather than found among the siblings: a folder of a thousand files is
        // one lookup, not a thousand.
        child = await parent.getFileHandle(name).catch(() => parent.getDirectoryHandle(name))
      } catch {
        // Neither a file nor a folder by that name, or no parent folder: no entry.
        return null
      }
      return entryOf(dir, child)
    },
    async read(path) {
      const [dir, name] = parentAndName(path)
      const handle = await (await folder(dir, false)).getFileHandle(name)
      return new Uint8Array(await (await handle.getFile()).arrayBuffer())
    },
    async write(path, data) {
      const [dir, name] = parentAndName(path)
      const handle = await (await folder(dir, true)).getFileHandle(name, { create: true })
      const writable = await handle.createWritable()
      await writable.write(typeof data === 'string' ? data : new Blob([data as BlobPart]))
      await writable.close()
    },
    async mkdir(path) {
      await folder(path, true)
    },
    async remove(path) {
      const [dir, name] = parentAndName(path)
      await (await folder(dir, false)).removeEntry(name, { recursive: true })
    },
  }
}

/** `null` for an entry that vanished between the listing and its read; any other failure stays. */
function goneOrThrow(error: unknown): null {
  if (error instanceof DOMException && error.name === 'NotFoundError') return null
  throw error
}

function byFolderThenName(a: FileEntry, b: FileEntry): number {
  if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
}

/** The browser's private storage, created on first use. */
export async function opfsRoot(): Promise<FileSystemDirectoryHandle> {
  if (!navigator.storage?.getDirectory)
    throw new Error('This browser has no private file storage (OPFS)')
  return navigator.storage.getDirectory()
}

/** Asks the browser to keep the private storage rather than evict it under pressure. */
export async function persistStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}

type PermissionHandle = FileSystemDirectoryHandle & {
  queryPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>
}

/** Read-write access to a picked folder, asked again after a reload (a user gesture may be needed). */
export async function ensureFolderAccess(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const asking = handle as PermissionHandle // the permission methods are not in the DOM typings yet
  if ((await asking.queryPermission?.({ mode: 'readwrite' })) === 'granted') return true
  return (await asking.requestPermission?.({ mode: 'readwrite' })) === 'granted'
}

type PickerWindow = Window & {
  showDirectoryPicker?: (options?: {
    mode?: 'readwrite'
    id?: string
  }) => Promise<FileSystemDirectoryHandle>
}

/** Whether this browser can open a folder of the disk (Chromium browsers). */
export const canPickFolder = () =>
  typeof (window as PickerWindow).showDirectoryPicker === 'function'

export async function pickFolder(): Promise<FileSystemDirectoryHandle> {
  const picker = (window as PickerWindow).showDirectoryPicker // absent outside Chromium
  if (!picker) throw new Error('This browser cannot open a folder of the disk; use Chrome or Edge')
  return picker({ mode: 'readwrite', id: 'trillion3d-project' })
}
