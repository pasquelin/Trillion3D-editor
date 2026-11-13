import { create } from 'zustand'
import { documentIdParts, frontKind, useFrontDocument } from '@/features/shell/documents'
import { actorsById } from '@/model/hierarchy'
import { useEditorStore, type EditorMode } from '@/stores/editor'
import {
  pieceKey,
  SCENE_DOCUMENT,
  selectActors,
  showLevelDocument,
  useLevelStore,
} from '@/stores/level'
import { modelShows, modesOf } from './documentModes'
import { modelModeKeeps } from './viewportToolFacts'

/**
 * The level document the viewport edits follows the tab in front: the scene's for its own tab and
 * its sequence's, a model's or a pawn's for theirs (`sceneDocument`), each in the modes its tab
 * offers.
 */

/**
 * The last tab brought in front that edits a level document — the scene's, a sequence's, a
 * model's, a pawn's —, whose view the actions reach (`useViewport`); a tab of any other kind leaves
 * it as it is. The scene's and a sequence's edit one document, each through a view of its own.
 */
export const useEditedTab = create<{ id: string | null }>(() => ({ id: null }))

/**
 * The level document a tab edits: the scene for its own tab and its sequences', a model's or a
 * pawn's for its tab; null for any other tab, which leaves the one edited as it is.
 */
function levelDocumentOfTab(id: string | null): string | null {
  const parts = documentIdParts(id)
  if (parts?.kind === 'level' || parts?.kind === 'levelSequence') return SCENE_DOCUMENT
  if (!parts?.path) return null
  return parts.kind === 'model' || parts.kind === 'pawn' ? pieceKey(parts.kind, parts.path) : null
}

/**
 * A model's mode keeps to what it works on: the tool in hand one its column shows — Select where it
 * hides it —, the selection what it lists (its bones, or its parts).
 */
export function keepToModelMode(mode: EditorMode): void {
  if (!modelModeKeeps(mode, useEditorStore.getState().gizmoMode))
    useEditorStore.setState({ gizmoMode: 'select' })
  const shows = modelShows(mode)
  const { level, selection } = useLevelStore.getState()
  if (!level) return
  const byId = actorsById(level)
  const kept = selection.filter(id => {
    const actor = byId.get(id)
    return !actor || shows(actor)
  })
  if (kept.length !== selection.length) selectActors(kept)
}

/** The scene's mode while another tab is in front, given back with the scene. */
let sceneMode: EditorMode | null = null

/**
 * The document edited made the front tab's again, once one of its documents is open. Each tab
 * works in its own modes (`modesOf`): one it does not offer falls back to Select, the scene's own
 * kept and given back with the scene's own tab.
 */
export function editFrontDocument(): void {
  const id = useFrontDocument.getState().id
  const key = levelDocumentOfTab(id)
  if (!key || !showLevelDocument(key)) return
  useEditedTab.setState({ id })
  const { mode } = useEditorStore.getState()
  const offered = modesOf(frontKind())
  if (frontKind() === 'level') {
    const back = [sceneMode, mode].find(one => one !== null && offered.includes(one)) ?? 'select'
    sceneMode = null
    if (back !== mode) useEditorStore.setState({ mode: back })
  } else if (!offered.includes(mode)) {
    if (modesOf('level').includes(mode)) sceneMode ??= mode
    useEditorStore.setState({ mode: 'select' })
  }
  // A model comes forward keeping to its mode, whatever it held when it was left.
  if (frontKind() === 'model') keepToModelMode(useEditorStore.getState().mode)
}

/** Keeps the document edited the one whose tab is in front: a scene's, a model's or a pawn's. */
export const followFrontTab = (): (() => void) => useFrontDocument.subscribe(editFrontDocument)
