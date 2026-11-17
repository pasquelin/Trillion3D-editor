import { create } from 'zustand'
import { onProjectModules, projectModules } from '@/engine/openProjectModules'
import { documentIdParts, frontKind, useFrontDocument } from '@/features/shell/documents'
import { actorsById } from '@/model/hierarchy'
import { useEditorStore, type EditorMode } from '@/stores/editor'
import {
  pieceKey,
  SCENE_DOCUMENT,
  selectActors,
  showLevelDocument,
  showSceneDocument,
  useLevelStore,
} from '@/stores/level'
import { modelShows, modesOf } from './documentModes'
import { modelModeKeeps } from './viewportToolFacts'

/**
 * The level document the viewport edits follows the tab in front: the scene's for its own tab and
 * its sequence's — none for a sequence's with no scene open —, a model's or an avatar's for theirs
 * (`sceneDocument`), each in the modes its tab offers.
 */

/**
 * The last tab brought in front that edits a level document — the scene's, a sequence's, a
 * model's, an avatar's —, whose view the actions reach (`useViewport`); a tab of any other kind leaves
 * it as it is. The scene's and a sequence's edit one document, each through a view of its own.
 */
export const useEditedTab = create<{ id: string | null }>(() => ({ id: null }))

/**
 * Brings forward the level document tab `id` edits — the scene for its own tab, a model's or an
 * avatar's for theirs —; false while it is not open, and for any other tab, which leaves the one
 * edited as it is. A sequence's tab acts on the scene its view shows, or on its own stage: it
 * brings the scene forward, or, with none open, leaves every other document behind
 * (`showSceneDocument`), and is the edited tab either way.
 */
function showDocumentOfTab(id: string | null): boolean {
  const parts = documentIdParts(id)
  if (parts?.kind === 'levelSequence') {
    showSceneDocument()
    return true
  }
  if (parts?.kind === 'level') return showLevelDocument(SCENE_DOCUMENT)
  if (!parts?.path || (parts.kind !== 'model' && parts.kind !== 'avatar')) return false
  return showLevelDocument(pieceKey(parts.kind, parts.path))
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
 * kept and given back with the scene's own tab — unless its module was switched off meanwhile.
 */
export function editFrontDocument(): void {
  const id = useFrontDocument.getState().id
  if (!showDocumentOfTab(id)) return
  useEditedTab.setState({ id })
  const { mode } = useEditorStore.getState()
  const modules = projectModules()
  const offered = modesOf(frontKind(), modules)
  if (frontKind() === 'level') {
    const back = [sceneMode, mode].find(one => one !== null && offered.includes(one)) ?? 'select'
    sceneMode = null
    if (back !== mode) useEditorStore.setState({ mode: back })
  } else if (!offered.includes(mode)) {
    if (modesOf('level', modules).includes(mode)) sceneMode ??= mode
    useEditorStore.setState({ mode: 'select' })
  }
  // A model comes forward keeping to its mode, whatever it held when it was left.
  if (frontKind() === 'model') keepToModelMode(useEditorStore.getState().mode)
}

/**
 * The mode in front kept to those its tab offers as the project's modules change: one of a module
 * switched off — Landscape, the terrain off — falls back to Select, its panel and its tools going
 * with it.
 */
function keepToOfferedMode(): void {
  const { mode } = useEditorStore.getState()
  if (!modesOf(frontKind(), projectModules()).includes(mode))
    useEditorStore.setState({ mode: 'select' })
}

/**
 * Keeps the document edited the one whose tab is in front: a scene's, a model's or an avatar's; and
 * its mode one the project's modules leave it.
 */
export function followFrontTab(): () => void {
  const stopTabs = useFrontDocument.subscribe(editFrontDocument)
  const stopModules = onProjectModules(keepToOfferedMode)
  return () => {
    stopTabs()
    stopModules()
  }
}
