import { listeners } from '@/helpers/listeners'
import { isUnder } from '@shared/domain/folder'
import { INDEX_FOLDER } from '@shared/domain/project'
import { assetKindOf } from '@/model/project'
import { onFileChange } from './project'

/**
 * The pictures shown as they are being painted, before they are saved: by project path, the URL of
 * the picture as its tab draws it now. What reads a project file by URL (`editorAssets.url`) reads
 * this one first, so the scene shows a texture, a material's picture or a sky stroke by stroke;
 * once the picture is saved or its edits let go, the file speaks for it again.
 */
const live = new Map<string, string>()
const changes = listeners<string>()

/**
 * How long a URL replaced stays readable: a scene that asked for it a moment ago is still reading
 * it. Freed after, or every stroke of a session would keep its picture in memory.
 */
const KEPT_MS = 10_000

const letGo = (url: string): void => {
  setTimeout(() => URL.revokeObjectURL(url), KEPT_MS)
}

/** The URL of what `path` shows now, when it is being painted and unsaved. */
export const livePictureUrl = (path: string): string | undefined => live.get(path)

/** Told the path of each picture whose live look changed — or that went back to its file. */
export const onLivePicture = changes.on

/** `path` shows `png` now. */
export function showLivePicture(path: string, png: Uint8Array<ArrayBuffer>): void {
  const before = live.get(path)
  live.set(path, URL.createObjectURL(new Blob([png], { type: 'image/png' })))
  if (before) letGo(before)
  changes.emit(path)
}

/** `path` shows its file again: saved, or its edits let go. */
export function endLivePicture(path: string): void {
  const before = live.get(path)
  if (before === undefined) return
  live.delete(path)
  letGo(before)
  changes.emit(path)
}

/**
 * A picture of the project, not a thumbnail the editor keeps for itself: what an edit of which
 * is worth reading again. A compile's hundreds of files, a script saved, a sound — none of them.
 */
const isProjectPicture = (path: string): boolean =>
  assetKindOf(path) === 'texture' && !isUnder(path, INDEX_FOLDER)

/**
 * Told the path of each picture whose look changed: its file written, or its live look (`live`).
 * What draws a picture — a mesh, a material, a terrain, a sky — reads it again then.
 */
export function onPictureLook(listen: (path: string, live: boolean) => void): () => void {
  const files = onFileChange(({ path, kind }) => {
    if (kind === 'write' && isProjectPicture(path)) listen(path, false)
  })
  const painted = onLivePicture(path => listen(path, true))
  return () => {
    files()
    painted()
  }
}
