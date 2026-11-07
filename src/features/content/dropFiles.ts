import type { DragLike } from '@/helpers/drag'

/** Files of the user's disk arriving in the page: from a drop (folders walked) or a picker. */

/** A file and where it sits among what arrived: `Robot/textures/skin.png` for a dropped folder. */
export type IncomingFile = { file: File; path: string }

/** Whether a drag carries files of the disk, readable at hover (their names are not, yet). */
export const carriesDiskFiles = (event: DragLike): boolean =>
  event.dataTransfer?.types.includes('Files') ?? false

const isFileEntry = (entry: FileSystemEntry): entry is FileSystemFileEntry => entry.isFile
const isFolderEntry = (entry: FileSystemEntry): entry is FileSystemDirectoryEntry =>
  entry.isDirectory

const fileOf = (entry: FileSystemFileEntry) =>
  new Promise<File>((resolve, reject) => entry.file(resolve, reject))

async function childrenOf(entry: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = entry.createReader()
  const all: FileSystemEntry[] = []
  // A reader answers by batches (100 in Chromium) until it answers an empty one.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    )
    if (!batch.length) return all
    all.push(...batch)
  }
}

async function walk(entry: FileSystemEntry, prefix: string, out: IncomingFile[]): Promise<void> {
  // Hidden files (`.DS_Store`, `.git`) are the system's, not the user's.
  if (entry.name.startsWith('.')) return
  const path = prefix ? `${prefix}/${entry.name}` : entry.name
  if (isFileEntry(entry)) out.push({ file: await fileOf(entry), path })
  else if (isFolderEntry(entry))
    for (const child of await childrenOf(entry)) await walk(child, path, out)
}

/**
 * What a drop brought, folders walked. Call it inside the drop handler itself: the browser
 * empties `items` once the handler returns, though the entries taken from it stay readable.
 */
export function droppedFiles(transfer: DataTransfer): Promise<IncomingFile[]> {
  const entries = [...transfer.items]
    .filter(item => item.kind === 'file')
    .map(item => item.webkitGetAsEntry())
    .filter(entry => entry !== null)
  const loose = [...transfer.files].map(file => ({ file, path: file.name }))
  return entries.length ? walkAll(entries) : Promise.resolve(loose)
}

async function walkAll(entries: readonly FileSystemEntry[]): Promise<IncomingFile[]> {
  const out: IncomingFile[] = []
  for (const entry of entries) await walk(entry, '', out)
  return out
}

/** Asks the user for files of the disk. Resolves empty when the picker is cancelled. */
export function pickDiskFiles(accept?: string, multiple = true): Promise<File[]> {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = multiple
    if (accept) input.accept = accept
    input.addEventListener('change', () => resolve([...(input.files ?? [])]), { once: true })
    input.addEventListener('cancel', () => resolve([]), { once: true })
    input.click()
  })
}
