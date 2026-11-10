import { documentIdParts, useFrontDocument } from '@/features/shell/documents'
import { MODEL_LIGHT, PREVIEW_BACKGROUND } from '@/engine/previewStage'
import { emptyLevel } from '@/model/factory'
import type { Level } from '@/model/level'
import { holdGeometry, releaseGeometry, renameGeometryOwner } from '@/runtime/geometryBlocks'
import { gltfName } from '@/runtime/gltfContainer'
import { readModelScene } from '@/runtime/gltfScene'
import {
  closeLevelDocument,
  isDocumentDirty,
  levelDocumentState,
  modelDocumentKey,
  moveLevelDocument,
  parkLevelDocument,
  pawnDocumentKey,
  SCENE_DOCUMENT,
  showLevelDocument,
  useLevelStore,
} from '@/stores/level'
import { useEditorStore, type EditorMode } from '@/stores/editor'
import { projectFs } from '@/stores/project'

/**
 * A glTF model opened as a scene, as Blender opens one: its nodes the actors of a scene document
 * of its own (`model:<path>`), its skeleton's joints bones among them, edited in the scene editor
 * itself — its Outliner, Details, tools and ⌘Z — whenever its tab is in front.
 */

/** The readings under way or done, by path: a tab and an action asking at once read once. */
const readings = new Map<string, Promise<void>>()

/** The node of its file each actor of an open model was read from, by the model's document. */
const sourceNodes = new Map<string, Map<string, number>>()

/** The node of `path`'s file the actor `actorId` was read from: what its animations name. */
export const sourceNodeOf = (path: string, actorId: string): number | null =>
  sourceNodes.get(modelDocumentKey(path))?.get(actorId) ?? null

/** `path` written from `level`: each actor is now the node of its rank there (`writeModelScene`). */
export function writtenNodes(path: string, level: Level): void {
  sourceNodes.set(modelDocumentKey(path), new Map(level.actors.map((actor, at) => [actor.id, at])))
}

/**
 * The level document a tab edits: the scene for its own tab and its sequences', a model's or a
 * pawn's for its tab; null for any other tab, which leaves the one edited as it is.
 */
function levelDocumentOfTab(id: string | null): string | null {
  const parts = documentIdParts(id)
  if (parts?.kind === 'level' || parts?.kind === 'levelSequence') return SCENE_DOCUMENT
  if (!parts?.path) return null
  if (parts.kind === 'model') return modelDocumentKey(parts.path)
  return parts.kind === 'pawn' ? pawnDocumentKey(parts.path) : null
}

/** The scene's mode while a model is edited, given back with the scene. */
let sceneMode: EditorMode | null = null

/**
 * The document edited made the front tab's again, once one of its documents is open. A model or a
 * pawn is worked in Select mode — landscape and foliage are the scene's —, the scene's own coming
 * back with it.
 */
export function editFrontDocument(): void {
  const key = levelDocumentOfTab(useFrontDocument.getState().id)
  if (!key || !showLevelDocument(key)) return
  const { mode } = useEditorStore.getState()
  if (key === SCENE_DOCUMENT) {
    if (sceneMode && sceneMode !== mode) useEditorStore.setState({ mode: sceneMode })
    sceneMode = null
  } else if (mode !== 'select') {
    sceneMode ??= mode
    useEditorStore.setState({ mode: 'select' })
  }
}

/** Keeps the document edited the one whose tab is in front: a scene's, a model's or a pawn's. */
export const followFrontTab = (): (() => void) => useFrontDocument.subscribe(editFrontDocument)

async function read(path: string): Promise<void> {
  const key = modelDocumentKey(path)
  const nodes = new Map<string, number>()
  const actors = readModelScene(
    await projectFs().read(path),
    path,
    block => holdGeometry(key, block),
    (actorId, node) => nodes.set(actorId, node),
  )
  sourceNodes.set(key, nodes)
  // No camera of its own: the view frames the whole model.
  const { editorCamera: _camera, ...level } = emptyLevel(gltfName(path))
  // Looked at as its preview was: no sky — the scene it goes into has its own —, on grey, under
  // the view's studio light (`lightAsStudio`) at a held exposure.
  const settings = {
    ...level.settings,
    sky: false,
    background: PREVIEW_BACKGROUND,
    post: { exposure: MODEL_LIGHT.exposure },
  }
  parkLevelDocument(key, path, { ...level, settings, actors })
  editFrontDocument()
}

/**
 * The glTF model `path` opened as a scene, read once while it stays open; edited at once when its
 * tab is in front. Refused, saying why, for a file it cannot read.
 */
export function openModelScene(path: string): Promise<void> {
  if (levelDocumentState(modelDocumentKey(path))) return Promise.resolve()
  const known = readings.get(path)
  if (known) return known
  const reading = read(path)
  readings.set(path, reading)
  // Settled, the document open answers for it — or nothing does, and the next asks read again.
  const settled = () => readings.delete(path)
  reading.then(settled, settled)
  return reading
}

/** The models `model.save` writes: their own write is no change from outside (`rereadModelScene`). */
const writing = new Set<string>()

/** `write`, the model `path` written by its own document. */
export async function writingModel<T>(path: string, write: () => Promise<T>): Promise<T> {
  writing.add(path)
  try {
    return await write()
  } finally {
    writing.delete(path)
  }
}

/**
 * The model `path` read again once its file was written from outside — its picture painted, its
 * source put back —, unless it holds edits its file lacks: those stay, as a scene's do.
 */
export async function rereadModelScene(path: string): Promise<void> {
  const key = modelDocumentKey(path)
  if (writing.has(path) || !levelDocumentState(key)) return
  if (isDocumentDirty(useLevelStore.getState(), key)) return
  closeModelScene(path)
  await openModelScene(path)
}

/** The model open as a scene from `from`, its file moved to `to`: the same document, keyed anew. */
export function moveModelScene(from: string, to: string): void {
  moveLevelDocument(modelDocumentKey(from), to)
  renameGeometryOwner(modelDocumentKey(from), modelDocumentKey(to))
  const nodes = sourceNodes.get(modelDocumentKey(from))
  sourceNodes.delete(modelDocumentKey(from))
  if (nodes) sourceNodes.set(modelDocumentKey(to), nodes)
}

/** The model `path` open as a scene closed, its geometry let go. */
export function closeModelScene(path: string): void {
  const key = modelDocumentKey(path)
  closeLevelDocument(key)
  releaseGeometry(key)
  sourceNodes.delete(key)
}
