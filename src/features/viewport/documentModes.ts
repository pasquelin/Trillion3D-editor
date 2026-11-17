import { moduleOn, type ModuleTag, type ProjectModules } from '@/engine/projectModules'
import type { DocumentKind } from '@/features/shell/documents'
import { FOLIAGE_MODE } from '@/model/foliageModule'
import { editsModelFile, editsAvatar, useLevelStore, type LevelState } from '@/stores/level'
import type { Actor } from '@/model/level'
import type { EditorMode } from '@/stores/editor'

/**
 * The modes each kind of tab works in, in the mode menu's order, as a scene editor's modes and a
 * skeletal mesh editor's: a scene is selected, landscaped and planted; a model is its mesh, its
 * skeleton, its motions and its sculpting. An avatar, a composition of parts, is selected alone, as
 * any other tab.
 */
const MODES_OF: Partial<Record<DocumentKind, readonly EditorMode[]>> = {
  level: ['select', 'landscape', 'foliage'],
  // A sequence's view is a second canvas on the scene's world, and the terrain and foliage
  // brushes hear the scene's own canvas alone: they are worked in the scene's tab.
  levelSequence: ['select'],
  model: ['select', 'skeleton', 'animation', 'sculpt'],
}

/**
 * The engine module a mode works through (`projectModules.ts`): not offered while the project
 * switches it off — the mode menu, `editor.setMode`, the mode in front falling back to Select.
 */
const MODE_MODULES: Partial<Record<EditorMode, ModuleTag>> = {
  // The terrains it sculpts and paints, the layers it scatters over them: the terrain's.
  landscape: 'terrain',
  // The foliage's types and tools, and the terrain's grass: offered while either is on.
  foliage: FOLIAGE_MODE,
  // A model's motions shown, retargeted and written: the animation's. Its Skeleton mode edits
  // bones, which are the file's data, read and drawn without the module.
  animation: 'animation',
}

/** The module mode `mode` is of; undefined for one of none. */
export const moduleOfMode = (mode: EditorMode): ModuleTag | undefined => MODE_MODULES[mode]

/** The modes the tab of `kind` offers in a project of `modules`, none of a module switched off. */
export const modesOf = (
  kind: DocumentKind | null,
  modules: ProjectModules,
): readonly EditorMode[] =>
  ((kind && MODES_OF[kind]) || ['select']).filter(mode => moduleOn(modules, moduleOfMode(mode)))

/** The kind of the level document edited — the scene, a model, an avatar —: the one the viewport
 *  shows, whose modes it works in, whichever tab is in front of the centre. */
const editedKindIn = (state: LevelState): DocumentKind =>
  editsModelFile(state) ? 'model' : editsAvatar(state) ? 'avatar' : 'level'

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
