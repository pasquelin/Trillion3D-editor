import { listeners } from '@/helpers/listeners'
import type { FloatImage } from '@shared/domain/floatPicture'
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

/**
 * The float pictures shown as they are painted, by path: their light, reduced to the widest dome
 * hanging each (`widestHung`), handed to the skies that hang them (`PAINTED_SKIES`) — no file
 * written and read between, which at 8192 × 4096 is seconds of the page's thread at each step.
 */
const lit = new Map<string, FloatImage>()

/** The pictures a sky hangs now: the width each dome hanging it shows it at, one a dome. */
const hung = new Map<string, number[]>()
const hangs = listeners<string>()

/** `path`, a float picture, shows `light` now in the skies that hang it. */
export function showLiveLight(path: string, light: FloatImage): void {
  lit.set(path, light)
  changes.emit(path)
}

/** `path` shows its file again: saved, or its edits let go. */
export function endLivePicture(path: string): void {
  const before = live.get(path)
  const shown = lit.delete(path)
  live.delete(path)
  if (before !== undefined) letGo(before)
  if (before !== undefined || shown) changes.emit(path)
}

/** How wide the widest dome hanging `path` shows it, or null when no sky hangs it. */
export function widestHung(path: string): number | null {
  const widths = hung.get(path)
  return widths ? Math.max(...widths) : null
}

/**
 * Told the path of each picture a sky starts to hang, or a wider dome starts to: its unsaved edits
 * may show there, as wide as it shows them.
 */
export const onSkyHang = hangs.on

/**
 * What a sky's dome reads a painted float picture through (`createHungPanorama`'s `painted`): its
 * light as painted, and the pictures it hangs at the width it shows them, held until let go.
 */
export const PAINTED_SKIES = {
  lightOf: (path: string): FloatImage | undefined => lit.get(path),
  hang(path: string, width: number): () => void {
    const widest = widestHung(path)
    hung.set(path, [...(hung.get(path) ?? []), width])
    if (widest === null || width > widest) hangs.emit(path)
    let held = true
    return () => {
      if (!held) return
      held = false
      const widths = hung.get(path) ?? []
      widths.splice(widths.indexOf(width), 1)
      if (widths.length > 0) return
      hung.delete(path)
      // Its light is held for no one: a sky hanging it again is handed it anew (`onSkyHang`).
      lit.delete(path)
    }
  },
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
