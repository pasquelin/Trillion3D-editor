import { useState } from 'react'
import { isAtOrUnder } from '@shared/domain/folder'
import type { SkyboxContent } from '@shared/domain/skybox'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import { isSkyDocument } from '@/model/skybox'
import { skyContentOf } from '@/runtime/sky/skyDress'
import { readText } from '@/vfs/types'
import { skyboxDocuments } from './skyboxDocuments'

/**
 * The sky a path names, as a panel reads it: the open tab's, the file's, or `null` for a path that
 * names no sky or one that does not read. ADS's `useSkySource`: reading is what `read` does once
 * files settle, never a paint, and it never holds the document, which only its tab edits.
 */
export function useSkyDocument(path: string | null | undefined): SkyboxContent | null {
  const open = skyboxDocuments.useEntries(state => (path ? state.entries[path]?.value : undefined))
  const [copy, setCopy] = useState<{ path: string; sky: SkyboxContent } | null>(null)
  const wanted = path && !open && isSkyDocument(path) ? path : null
  useFilesSettled(
    async (fs, alive) => {
      if (!wanted) return
      let sky: SkyboxContent | null = null
      try {
        sky = skyContentOf(await readText(fs, wanted), wanted)
      } catch {
        // The row says so: its choice reads « not found » only for a file that is gone, and a sky
        // that does not read shows no picture.
      }
      if (alive()) setCopy(sky && { path: wanted, sky })
    },
    [wanted],
    // A folder taken away is told by its own path: the sky inside it is gone too.
    change => wanted !== null && isAtOrUnder(wanted, change.path),
  )
  return open ?? (copy && copy.path === path ? copy.sky : null)
}
