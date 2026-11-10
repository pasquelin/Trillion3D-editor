import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { openDocument } from '@/features/shell/documents'
import { compiledManifestPath } from '@/model/compiledModel'
import { isGltfPath } from '@/runtime/gltfContainer'
import { noProject } from '@/stores/project'
import { openModelScene } from './modelScene'

const OPEN: ActionDef = defineAction({
  name: 'model.open',
  title: 'actions.model.open',
  description:
    "Opens a 3D model in a tab of its own, as Blender opens one: a glTF model (.glb, .gltf, or a model compiled from one — its folder or its manifest) opens as a scene, edited with the scene's own actions while its tab is in front (level.find, level.select, level.updateActor, level.addActor, level.undo…). Each node of the file is an actor under its parent: a node drawing one material a mesh, one drawing several a group holding a mesh per material; each mesh draws its part of the file (geometry) and wears its material, shared with every mesh of that material (materialShare: changing it on one changes it on all), its maps the pictures inside the file. A skeleton's joints are bone actors, and a mesh its skin bends names them (skin: its bones and their binding); its animations stay in the file, kept on save. A model compiled from another kind of file opens in its character tab, where its motions are looked at (character.open). Returns the file opened (path) and how: scene or character.",
  input: z.object({
    model: z
      .string()
      .describe('A .glb or .gltf of the project, or a compiled model: its folder or manifest'),
  }),
  risk: 'read',
  unavailable: noProject,
  run: async ({ model }) => {
    // Imported on the way, as the compile's actions are: its modules arrive with the first call.
    const { resolveModel } = await import('@/features/compile/modelTarget')
    const { source, folder, compiled } = await resolveModel(model)
    if (!source || !isGltfPath(source)) {
      if (!compiled) throw new Error(`${model} is neither a glTF model nor a compiled model`)
      openDocument('character', compiledManifestPath(folder))
      return { path: model, opened: 'character' }
    }
    openDocument('model', source)
    await openModelScene(source)
    return { path: source, opened: 'scene' }
  },
})

export const MODEL_OPEN_ACTIONS: ActionDef[] = [OPEN]
