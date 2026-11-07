import { z } from 'zod'
import type { DraggedAsset } from '@/features/content/assetDrag'
import { CREATABLES, creationOf } from '@/features/document/creatable'
import { runAction, type ActionResult } from '@/core/actions/registry'
import { isRecord } from '@shared/guards'
import { parsedJson } from '@shared/text'
import { dragChannel, type DragLike } from '@/helpers/drag'
import { entryOf, type LibraryEntry } from './libraryCatalog'
import { templateStem } from './templateWords'
import { materialDomainOf } from './libraryMaterials'

/** What a tile carries in a drag, its kind and id, so the drop can make the document it stands for. */
export const LIBRARY_DRAG = dragChannel('application/x-t3d-library', 'copy')

const CarriedTile = z.object({ kind: z.enum(CREATABLES), id: z.string() })

export const startDraggingTile = (entry: LibraryEntry, event: DragLike): void =>
  LIBRARY_DRAG.start(event, JSON.stringify({ kind: entry.kind, id: entry.id }))

/** The tile a drag carries, or none: another page's data may stand under our type. */
export function carriedTile(carried: string): LibraryEntry | null {
  const tile = CarriedTile.safeParse(parsedJson(carried))
  return tile.success ? entryOf(tile.data.kind, tile.data.id) : null
}

/**
 * What a tile does dropped on the scene: an effect lands where it falls; a surface or volume material
 * and a script need the actor under it. Everything else has no place in a scene, and offers no drag.
 */
export function sceneDropOf(entry: LibraryEntry): 'place' | 'wear' | null {
  if (entry.kind === 'particleSystem') return 'place'
  if (entry.kind === 'script') return 'wear'
  if (entry.kind !== 'material') return null
  const domain = materialDomainOf(entry.id)
  return domain === 'surface' || domain === 'volume' ? 'wear' : null
}

/**
 * The name a starting point proposes: its own words, or, where the file names what the game reads
 * it as (a control map's context), its id: a translated word would no longer be `character`.
 */
export const proposedName = (entry: LibraryEntry): string =>
  creationOf(entry.kind).namedByTemplate ? entry.id : templateStem(entry.kind, entry.id)

/**
 * Makes the document a tile stands for, through the very action an agent calls, which names it
 * after the tile (« Explosion moyenne », then « Explosion moyenne-2 ») in its role's folder.
 */
export const makeFromLibrary = (entry: LibraryEntry, open: boolean): Promise<ActionResult> =>
  runAction(creationOf(entry.kind).action, { [creationOf(entry.kind).field]: entry.id, open })

/** The asset a tile made, as a drop from the Content Browser would have carried it. */
export function madeAsset(entry: LibraryEntry, result: ActionResult): DraggedAsset | null {
  if (!result.ok || !isRecord(result.data)) return null
  const { path } = result.data
  return typeof path === 'string' ? { path, kind: entry.kind } : null
}
