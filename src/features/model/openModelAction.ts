import { z } from 'zod'
import { defineAction, runPart, type ActionDef } from '@/core/actions/registry'
import { openLoadedDocument } from '@/features/shell/documents'
import { moduleOfMode } from '@/features/viewport/documentModes'
import { isGltfPath } from '@/runtime/gltfContainer'
import { EditorModeSchema } from '@/stores/editor'
import { noProject } from '@/stores/project'
import { modelScenes } from './modelScene'

const OPEN: ActionDef = defineAction({
  name: 'model.open',
  title: 'actions.model.open',
  description:
    "Opens a 3D model in a tab of its own, as Blender opens one: a glTF model (.glb, .gltf, or a model compiled from one — its folder or its manifest) opens as a scene, edited with the scene's own actions while its tab is in front (level.find, level.select, level.updateActor, level.addActor, level.undo…). Each node of the file is an actor under its parent: a node drawing one material a mesh, one drawing several a group holding a mesh per material; each mesh draws its part of the file (geometry) and wears its material, shared with every mesh of that material (materialShare: changing it on one changes it on all), its maps the pictures inside the file. A skeleton's joints are bone actors, and a mesh its skin bends names them (skin: its bones and their binding); its animations stay in the file, kept on save. A model compiled from another kind of file is refused: export its source as one .glb. mode opens its tab in one of its modes (editor.setMode): animation looks at its motions. Returns the file opened (path) and how: scene.",
  input: z.object({
    model: z
      .string()
      .describe('A .glb or .gltf of the project, or a compiled model: its folder or manifest'),
    mode: EditorModeSchema.optional().describe(
      'The mode its tab works in once open: select (its mesh), skeleton, animation or sculpt',
    ),
  }),
  risk: 'read',
  unavailable: noProject,
  // A mode of a module the project switched off (Animation) refused before the tab opens.
  module: ({ mode }) => [mode && moduleOfMode(mode)],
  run: async ({ model, mode }, how) => {
    // Imported on the way, as the compile's actions are: its modules arrive with the first call.
    const { resolveModel } = await import('@/features/compile/modelTarget')
    const { source, compiled } = await resolveModel(model)
    if (!source || !isGltfPath(source))
      throw new Error(
        compiled
          ? `${model} was compiled from no glTF file the editor can open as a scene: export its source as one .glb, then open that`
          : `${model} is neither a glTF model nor a compiled model`,
      )
    await openLoadedDocument('model', source, () => modelScenes.open(source))
    if (mode) await runPart('editor.setMode', { mode }, how)
    return { path: source, opened: 'scene' }
  },
})

export const MODEL_OPEN_ACTIONS: ActionDef[] = [OPEN]
