import { onLivePicture } from '@/stores/livePictures'
import { onFileChange } from '@/stores/project'
import { skyboxDocuments } from './skyboxDocuments'

/**
 * ADS's `onSkyChange`, both halves of « a sky moved »: what a tab holds, where the edits land, and
 * the files, whose landing nothing else waits for, written or taken away (a folder taken away is
 * told by its own path) — or a panorama painted in the image editor, before it is saved. Each path
 * is told as it moves; one of the two alone is a viewport that follows an edit but not a file, or
 * a file but not an edit.
 */
export function onSkyChange(listen: (path: string) => void): () => void {
  const tabs = skyboxDocuments.useEntries.subscribe(({ entries }, { entries: before }) => {
    if (entries === before) return
    for (const path of new Set([...Object.keys(entries), ...Object.keys(before)]))
      if (entries[path] !== before[path]) listen(path)
  })
  const files = onFileChange(({ path, kind }) => {
    if (kind !== 'mkdir') listen(path)
  })
  const painted = onLivePicture(listen)
  return () => {
    tabs()
    files()
    painted()
  }
}
