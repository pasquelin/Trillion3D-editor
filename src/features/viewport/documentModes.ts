import type { DocumentKind } from '@/features/shell/documents'
import { editsModelFile, editsPawn, useLevelStore, type LevelState } from '@/stores/level'
import type { Actor } from '@/model/level'
import type { EditorMode } from '@/stores/editor'

/**
 * The modes each kind of tab works in, in the mode menu's order, as a scene editor's modes and a
 * skeletal mesh editor's: a scene is selected, landscaped and planted; a model is its mesh, its
 * skeleton, its motions and its sculpting. A pawn, a composition of parts, is selected alone, as
 * any other tab.
 */
const MODES_OF: Partial<Record<DocumentKind, readonly EditorMode[]>> = {
  level: ['select', 'landscape', 'foliage'],
  // A sequence's view is a second canvas on the scene's world, and the terrain and foliage
  // brushes hear the scene's own canvas alone: they are worked in the scene's tab.
  levelSequence: ['select'],
  model: ['select', 'skeleton', 'animation', 'sculpt'],
}

/** The modes the tab of `kind` offers. */
export const modesOf = (kind: DocumentKind | null): readonly EditorMode[] =>
  (kind && MODES_OF[kind]) || ['select']

/** The kind of the level document edited — the scene, a model, a pawn —: the one the viewport
 *  shows, whose modes it works in, whichever tab is in front of the centre. */
const editedKindIn = (state: LevelState): DocumentKind =>
  editsModelFile(state) ? 'model' : editsPawn(state) ? 'pawn' : 'level'

/** The kind of the level document edited, followed. */
export const useEditedKind = (): DocumentKind => useLevelStore(editedKindIn)

/**
 * What a mode is called in the tab of `kind`, as `viewport.editorModes` names it: a model's Select
 * works on its mesh, « Maillage ».
 */
export const modeNameOf = (mode: EditorMode, kind: DocumentKind | null): EditorMode | 'mesh' =>
  kind === 'model' && mode === 'select' ? 'mesh' : mode

/**
 * What a model's tab shows in the mode it works in — its Outliner, what a click picks —, as a
 * skeletal mesh editor's: its bones alone with its skeleton or its motions, its parts and groups
 * without them in its mesh.
 */
export function modelShows(mode: EditorMode): (actor: Actor) => boolean {
  const bones = showsBones(mode)
  return actor => (actor.kind === 'bone') === bones
}

/** `modelShows` in a model's tab; a scene's shows everything (null). */
export const modeShows = (mode: EditorMode, model: boolean): ((actor: Actor) => boolean) | null =>
  model ? modelShows(mode) : null

/** The modes of a model's tab that work on its skeleton: its bones listed, picked and drawn. */
export const showsBones = (mode: EditorMode): boolean => mode === 'skeleton' || mode === 'animation'
