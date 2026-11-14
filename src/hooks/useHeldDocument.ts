import { useState } from 'react'
import type { FileDocuments } from '@/stores/fileDocuments'
import { normalizePath } from '@/vfs/types'
import { useFilesSettled } from './useFilesSettled'

/**
 * A file of a document family as its tab holds it (unsaved edits included), else as its file says,
 * read again when it changes; null without a path, or until it is read. A Details section's
 * reader: it holds nothing — the document is let go of with the section, and an older format is
 * not settled by a glance (`seen`) —; unlike `useFileDocument`, it hears no key and says nothing
 * of a file that cannot be read.
 */
export function useHeldDocument<T>(
  documents: FileDocuments<T>,
  path: string | undefined,
): T | null {
  const held = documents.useEntries(state => (path ? state.entries[path]?.value : undefined))
  const [read, setRead] = useState<{ path: string; value: T } | null>(null)
  const holds = held !== undefined
  useFilesSettled(
    async (_fs, alive) => {
      // Held, its tab's value is shown: the file is read again once that is let go of.
      if (!path || holds) return
      const value = await documents.peek(path).catch(() => null)
      if (alive()) setRead(value === null ? null : { path, value })
    },
    [documents, path, holds],
    change => path !== undefined && change.path === normalizePath(path),
  )
  return held ?? (read && read.path === path ? read.value : null)
}
