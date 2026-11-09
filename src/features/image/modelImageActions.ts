import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { noProject } from '@/stores/project'
import { normalizePath } from '@/vfs/types'
import { listModelImages, modelFileOf } from './modelPictures'

/**
 * The images a glTF model carries, for agents: listed with the path each opens by. Opening one is
 * `image.open` on that path, saving it `image.save` — one entry point per action.
 */
export const MODEL_IMAGE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'model.listImages',
    title: 'actions.model.listImages',
    description:
      "Lists the images a glTF model carries — a .glb or a .gltf, named itself or by the model compiled from it (its folder or its manifest). Each with its index in the file's images, name, kind (mime), size in bytes and in pixels, where the file keeps it (stored: buffer — a buffer view of the .glb's binary or of a .gltf's buffer —, dataUri, file — a picture beside the .gltf, named in file —, or missing), the material maps that show it (uses: material index and name, slot — baseColor, metallicRoughness, normal, occlusion, emissive, or an extension's, clearcoat…; via: the texture extension that gives it, EXT_texture_webp…, null for the texture's own source), and path: the document image.open paints it by (`Models/Car.glb#images/2.png`), which image.save writes back into the model in its own kind before compiling again the models made from it. refusal says why one cannot be painted, by kind — compressed (KTX2 or DDS, compressed for the graphics card), unknown (a kind it does not paint, or bytes it cannot read), unwritable (kept in a .bin file the .gltf's meshes share) — and in words (reason); null when it can.",
    input: z.object({
      model: z
        .string()
        .describe(
          'A glTF file (`Models/Car.glb`), or a model compiled from one: its folder (`Models/Car`) or its manifest',
        ),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ model }) => {
      const file = await modelFileOf(normalizePath(model))
      return { model: file, images: await listModelImages(file) }
    },
  }),
]
