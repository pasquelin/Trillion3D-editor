import { mdiFile, mdiFolder } from '@mdi/js'
import { UiIcon } from '@/components/UiIcon'

/**
 * What an entry stands for, which decides the SHAPE a tile draws: a folder, a plain file, a
 * file the editor opens as a document and which keeps the glyph of its own space, or a compiled
 * model — a folder on disk, one asset here. ADS's `EntryKind`, renamed: the editor already calls
 * an entry's asset kind that (`fileOps.ts`).
 */
export type EntryShape = 'folder' | 'file' | 'document' | 'model'

/** The tile draws a filled silhouette where the tree draws an outline, emblem apart. */
const SOLID: Record<'folder' | 'file', string> = { folder: mdiFolder, file: mdiFile }

export type EntryFaceProps = {
  kind: EntryShape
  /** A document's space glyph, the section a folder serves, or the model glyph. */
  icon: string
  /**
   * The kind's hue, which the shape wears whole: a folder under its emblem, a file, a document or
   * a model as its silhouette or glyph — the colour the tree gives it. None keeps the grey.
   */
  ink?: string
}

/**
 * The shape a grid tile draws where it has no picture.
 *
 * The tree inks the GLYPH and the grid inks the FOLDER: measured, a section's ink on the grey
 * silhouette reads 1.65:1 dark and 1.36 light, under the 3 WCAG 1.4.11 asks of a glyph that
 * informs. `tokensHue.test.ts` holds the pair the tinted folder makes instead.
 */
export function EntryFace({ kind, icon, ink }: EntryFaceProps) {
  // A folder of no section keeps the plain grey silhouette: `icon` is then the folder glyph
  // itself, and knocking it out of its own shape would draw a folder inside a folder.
  const emblazoned = kind === 'folder' && ink !== undefined
  // ADS greys every file of the grid; the author asked a kind to wear one colour everywhere. The
  // ink fills the shape itself, on the panel's ground, where it clears 1.4.11 as the tree's glyph
  // does — never an emblem on the grey, which would not.
  const inked = ink !== undefined

  return (
    // Squared off rather than left to fill the slot: the emblem is placed by the folder path's
    // own coordinates, which only hold over the box that path is drawn in.
    <div className="relative aspect-square h-full">
      <UiIcon
        path={kind === 'document' || kind === 'model' ? icon : SOLID[kind]}
        size="fill"
        className={inked ? ink : 'text-muted/80'}
      />
      {emblazoned && (
        // The chassis grey the rails wear, Alban's call — not the ground the bare tile lets
        // through, which is `panel` and reads 1.19:1 against it.
        <span className="folder-emblem text-chassis">
          <UiIcon path={icon} size="fill" />
        </span>
      )}
    </div>
  )
}
