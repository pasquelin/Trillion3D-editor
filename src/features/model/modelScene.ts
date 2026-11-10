import { sceneDocument, studioLevel } from '@/features/document/sceneDocument'
import type { Level } from '@/model/level'
import { holdGeometry, releaseGeometry, renameGeometryOwner } from '@/runtime/geometryBlocks'
import { gltfName } from '@/runtime/gltfContainer'
import { readModelScene } from '@/runtime/gltfScene'
import { modelDocumentKey } from '@/stores/level'
import { projectFs } from '@/stores/project'

/**
 * A glTF model opened as a scene, as Blender opens one: its nodes the actors of a scene document
 * of its own (`model:<path>`), its skeleton's joints bones among them, edited in the scene editor
 * itself — its Outliner, Details, tools and ⌘Z — whenever its tab is in front.
 */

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
 * The glTF models open as scenes (`sceneDocument`): each read once while it stays open, its
 * geometry held by its document — let go as it closes, carried along as its file moves — and the
 * node each actor was read from known (`sourceNodeOf`). Refused, saying why, for a file it cannot
 * read. Read again once its file was written from outside — its picture painted, its source put
 * back —, unless it holds edits its file lacks.
 */
export const modelScenes = sceneDocument({
  kind: 'model',
  keyOf: modelDocumentKey,
  read: async path => {
    const key = modelDocumentKey(path)
    const nodes = new Map<string, number>()
    const actors = readModelScene(
      await projectFs().read(path),
      path,
      block => holdGeometry(key, block),
      (actorId, node) => nodes.set(actorId, node),
    )
    sourceNodes.set(key, nodes)
    return studioLevel(gltfName(path), actors)
  },
  closed: path => {
    const key = modelDocumentKey(path)
    releaseGeometry(key)
    sourceNodes.delete(key)
  },
  moved: (from, to) => {
    renameGeometryOwner(modelDocumentKey(from), modelDocumentKey(to))
    const nodes = sourceNodes.get(modelDocumentKey(from))
    sourceNodes.delete(modelDocumentKey(from))
    if (nodes) sourceNodes.set(modelDocumentKey(to), nodes)
  },
})
