import type { Geometry } from 'trillion3d'
import { z } from 'zod'
import { markOf } from '@/core/history'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { loadEngine } from '@/engine/loadEngine'
import { editSource, inSourceTurn, rewriteSource } from '@/features/character/sourceFile'
import { withProgress } from '@/features/compile/followJobs'
import { i18n } from '@/i18n/i18n'
import { TEXTURE_SLOTS, type Level } from '@/model/level'
import { modelImageOf } from '@/model/modelImage'
import { meshGeometry } from '@/runtime/build'
import { heldGeometry, type GeometryBlock } from '@/runtime/geometryBlocks'
import { writeModelScene, type ModelSceneParts, type PictureBytes } from '@/runtime/gltfSceneWrite'
import {
  editedPieceFile,
  levelDocumentState,
  markLevelDocumentSaved,
  isDocumentDirty,
  modelDocumentKey,
  useLevelStore,
} from '@/stores/level'
import { writeLog } from '@/stores/editor'
import { saveProfiles } from '@/features/character/characterMapping'
import { profileEdits } from '@/features/character/profileEdits'
import { modelScenes, sourceNodeOf, writtenNodes } from './modelScene'
import { noProject } from '@/stores/project'
import { projectFileBytes } from '@/vfs/projectUrls'
import { basename } from '@/vfs/types'

/** An engine geometry's numbers, as a block the writer lays into the file. */
function blockOf(geometry: Geometry): GeometryBlock {
  const read = (name: string): Float32Array | null => {
    const attribute = geometry.attributes[name]
    if (!attribute) return null
    const values = new Float32Array(attribute.count * attribute.itemSize)
    for (let at = 0; at < attribute.count; at++)
      for (let part = 0; part < attribute.itemSize; part++)
        values[at * attribute.itemSize + part] = attribute.getComponent(at, part)
    return values
  }
  const index = geometry.index
  return {
    positions: read('position') ?? new Float32Array(),
    normals: read('normal'),
    uvs: read('uv'),
    indices: index
      ? Uint32Array.from({ length: index.count }, (_, at) => index.getComponent(at, 0))
      : null,
    // A shape made in the editor: no bone bends it.
    joints: null,
    weights: null,
  }
}

/**
 * What the writer needs beside the document: each mesh's geometry — its block, or a shape added
 * since made by the engine as the scene draws it — and the pictures its maps name from the project.
 */
async function partsOf(level: Level, model: string): Promise<ModelSceneParts> {
  const engine = await loadEngine()
  const blocks = new Map<string, GeometryBlock>()
  const named = new Set<string>()
  for (const actor of level.actors) {
    if (actor.kind !== 'mesh') continue
    const held = actor.geometry ? heldGeometry(actor.geometry) : null
    blocks.set(actor.id, held ?? blockOf(meshGeometry(engine, actor)))
    for (const slot of TEXTURE_SLOTS) {
      const picture = actor.material[slot]
      if (picture && modelImageOf(picture)?.model !== model) named.add(picture)
    }
  }
  const read = await Promise.all(
    [...named].map(async (picture): Promise<[string, PictureBytes]> => [
      picture,
      // A picture inside another model is read out of it, as the scene shows it.
      await projectFileBytes(picture).then(({ bytes, type }) => ({ bytes, mime: type })),
    ]),
  )
  return {
    geometryOf: actor => blocks.get(actor.id) ?? null,
    pictures: new Map(read),
    nodeOf: actorId => sourceNodeOf(model, actorId),
  }
}

/** The model `path` written from `level`, and every model compiled from it compiled again. */
const saveIn = (path: string, level: Level) =>
  // Its own write: the document it was written from is not read again (`modelScenes.reread`).
  modelScenes.writing(path, () =>
    inSourceTurn(path, async () => {
      const parts = await partsOf(level, path)
      const compiles = await rewriteSource(path, undefined, models =>
        editSource(path, models, bytes => writeModelScene(bytes, path, level, parts)),
      )
      writtenNodes(path, level)
      return { path, compiles }
    }),
  )

/** The actors a glTF file holds as they are: a group, a bone, a mesh. */
const WRITTEN: ReadonlySet<string> = new Set(['group', 'bone', 'mesh'])

const SAVE: ActionDef = defineAction({
  name: 'model.save',
  title: 'actions.model.save',
  description:
    "Writes a model open as a scene (model.open) back into its glTF file, as ⌘S on its tab does: each actor a node under its parent, each mesh its geometry wearing its material — a material shared stays one, its other settings as the file had them —, every picture of the file kept, a picture of the project a map names laid into it, a shape added since (level.addActor) made into a mesh. The file is kept once as it first was beside every model compiled from it (character.restoreSource puts it back), and each one is compiled again: the scenes placing it show the new one once that is done (compile.wait). path is the model's file, the model whose tab is in front when left out. A skinned mesh is written bound to its bones, and the file's animations are kept, each on the bone or part it moved (a channel of an actor deleted since goes with it). Refused for a .gltf (export it as one .glb first). Returns path; compiles: one per model compiled from the file, its manifest (model) with the job started (job), or why it did not compile (error); and leftOut: the names of the actors the file cannot hold as they are — any kind but a group, a bone or a mesh, written as a bare node keeping its place, and an actor with components, written without them —, whole in the open document only.",
  input: z.object({
    path: z.string().optional().describe('The model’s .glb; the model in front when left out'),
  }),
  risk: 'files',
  unavailable: noProject,
  run: async ({ path }) => {
    const file = path ?? editedPieceFile(useLevelStore.getState(), 'model')
    if (!file)
      throw new Error('No model is open as a scene in front: name its path, or model.open it')
    const key = modelDocumentKey(file)
    const state = levelDocumentState(key)
    if (!state?.level) throw new Error(`${file} is not open as a scene: model.open opens it`)
    const { level } = state
    // The retarget corrections its Animation mode made: unsaved work of its tab, filed with it.
    const profiled = profileEdits.isDirty(file)
    const profiles = profiled ? await saveProfiles(file) : undefined
    // Corrections alone write no model and recompile nothing.
    if (profiled && !isDocumentDirty(useLevelStore.getState(), key))
      return { path: file, compiles: [], leftOut: [], profiles }
    const mark = markOf(state.history)
    const result = await withProgress(`${i18n.t('actions.model.save')} · ${basename(file)}`, () =>
      saveIn(file, level),
    )
    markLevelDocumentSaved(key, level, mark)
    // A glTF file holds nodes, meshes and materials: what else an action gave the document — a
    // light, a camera, a component — keeps its place as a bare node, and is said, not lost in
    // silence.
    const leftOut = level.actors
      .filter(actor => !WRITTEN.has(actor.kind) || actor.components.length > 0)
      .map(actor => actor.name)
    if (leftOut.length)
      writeLog(
        'warning',
        'model',
        i18n.t('documents.model.leftOut', { path: file, names: leftOut.join(', ') }),
      )
    return { ...result, leftOut, ...(profiles ? { profiles } : {}) }
  },
})

export const MODEL_SAVE_ACTIONS: ActionDef[] = [SAVE]
