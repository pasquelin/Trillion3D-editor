import {
  basename,
  dirname,
  joinPath,
  normalizePath,
  type FileEntry,
  type FileSystem,
} from '@/vfs/types'

/** Nothing at a path, said as a handle of the browser's says it: what `isGone` reads. */
const notFound = (message: string): DOMException => new DOMException(message, 'NotFoundError')

/** A project's files in memory, for the suites that need a store without touching one. */
export function memoryFileSystem(seed: Record<string, Uint8Array | string> = {}): FileSystem {
  const files = new Map<string, { data: Uint8Array; modified: number }>()
  const folders = new Set<string>([''])
  const encoder = new TextEncoder()

  const addFolders = (path: string) => {
    let dir = dirname(path)
    while (dir && !folders.has(dir)) {
      folders.add(dir)
      dir = dirname(dir)
    }
  }
  const put = (path: string, data: Uint8Array | string) => {
    const clean = normalizePath(path)
    files.set(clean, {
      data: typeof data === 'string' ? encoder.encode(data) : data,
      modified: Date.now(),
    })
    addFolders(clean)
  }
  for (const [path, data] of Object.entries(seed)) put(path, data)

  const entry = (path: string): FileEntry | null => {
    const file = files.get(path)
    if (file)
      return {
        path,
        name: basename(path),
        kind: 'file',
        size: file.data.byteLength,
        modified: file.modified,
      }
    if (folders.has(path))
      return { path, name: basename(path), kind: 'folder', size: 0, modified: 0 }
    return null
  }

  return {
    storage: 'memory',
    async list(dir) {
      const clean = normalizePath(dir)
      if (!folders.has(clean)) throw notFound(`No folder ${dir}`)
      const names = new Set<string>()
      for (const path of [...files.keys(), ...folders])
        if (path && dirname(path) === clean) names.add(path)
      return [...names]
        .map(path => entry(path))
        .filter((value): value is FileEntry => value !== null)
        .sort((a, b) =>
          a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'folder' ? -1 : 1,
        )
    },
    async stat(path) {
      return entry(normalizePath(path))
    },
    async read(path) {
      const file = files.get(normalizePath(path))
      if (!file) throw notFound(`No file ${path}`)
      return file.data
    },
    async write(path, data) {
      put(path, data)
    },
    async mkdir(path) {
      const clean = normalizePath(path)
      folders.add(clean)
      addFolders(joinPath(clean, 'x'))
    },
    async remove(path) {
      const clean = normalizePath(path)
      const inside = (p: string) => p === clean || p.startsWith(`${clean}/`)
      for (const p of [...files.keys()]) if (inside(p)) files.delete(p)
      for (const p of [...folders]) if (p && inside(p)) folders.delete(p)
    },
  }
}

/**
 * A store that folds case, as a folder picked on APFS or NTFS: `A.png` finds the `a.png` it holds,
 * a write there goes into that file under its own name, a listing names entries as they were made,
 * and an entry found by `stat` carries the spelling it was asked by, as a handle does in Chrome.
 * `held` is the store underneath, which spells each name as it really is.
 */
export function caseFoldingFileSystem(seed: Record<string, Uint8Array | string> = {}): {
  fs: FileSystem
  held: FileSystem
} {
  const held = memoryFileSystem(seed)
  const fold = (name: string) => name.normalize('NFC').toLowerCase()
  /** The path as the store spells it, each segment that exists found folded. */
  const spelt = async (path: string): Promise<string> => {
    let at = ''
    for (const part of normalizePath(path).split('/').filter(Boolean)) {
      const there = (await held.stat(at))?.kind === 'folder' ? await held.list(at) : []
      at = joinPath(at, there.find(entry => fold(entry.name) === fold(part))?.name ?? part)
    }
    return at
  }
  return {
    held,
    fs: {
      storage: 'folder',
      async list(dir) {
        const asked = normalizePath(dir)
        const entries = await held.list(await spelt(dir))
        return entries.map(entry => ({ ...entry, path: joinPath(asked, entry.name) }))
      },
      async stat(path) {
        const found = await held.stat(await spelt(path))
        const asked = normalizePath(path)
        return found && { ...found, path: asked, name: basename(asked) }
      },
      read: async path => held.read(await spelt(path)),
      write: async (path, data) => held.write(await spelt(path), data),
      mkdir: async path => held.mkdir(await spelt(path)),
      remove: async path => held.remove(await spelt(path)),
    },
  }
}
