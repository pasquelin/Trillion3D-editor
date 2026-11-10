import { z } from 'zod'
import { isCompiledManifest } from '@/model/compiledModel'
import { isGltfPath } from '@/runtime/gltfContainer'
import { projectPathOf } from '@/vfs/types'
import type { MotionSource } from './modelMotion'

/** A compiled model, by its manifest: what a model actor's source names. */
export const ModelManifest = z
  .string()
  .refine(isCompiledManifest, 'a compiled model: the project path of its manifest.json')

/** A model by its glTF file: the one its tab edits, as a scene, which every `character.*` action
 *  names it by — written as the tab names it, so `./Models/…` finds the tab `Models/…` opened. */
export const ModelFile = z
  .string()
  .refine(isGltfPath, 'a model by its glTF file: Models/Hero/Hero.glb')
  .transform(path => projectPathOf(path) ?? path)
  .describe(
    'A model by its glTF file (Models/Hero/Hero.glb; a compiled model keeps its own beside it): the model its tab edits, as a scene',
  )

/** A motion's source as the `character.*` actions take it: one of own, library, file, model. */
export const MotionSourceInput = z
  .object({
    own: z.string().optional().describe('A clip the model itself carries'),
    library: z.string().optional().describe("A clip of the editor's library (animation.library)"),
    file: z.string().optional().describe('A motion file of the project (Animations/Run.glb)'),
    model: ModelManifest.optional().describe('Another compiled model, whose clip `clip` is taken'),
    clip: z.string().optional().describe('With model: the name of its clip'),
  })
  .refine(
    source =>
      [source.own, source.library, source.file, source.model].filter(one => one !== undefined)
        .length === 1 && (source.model === undefined) === (source.clip === undefined),
    'one of own, library, file, or model with clip',
  )
export type MotionSourceInput = z.infer<typeof MotionSourceInput>

export function motionSourceOf(input: MotionSourceInput): MotionSource {
  if (input.own !== undefined) return { kind: 'own', name: input.own }
  if (input.library !== undefined) return { kind: 'library', name: input.library }
  if (input.file !== undefined) return { kind: 'file', path: input.file }
  return { kind: 'model', model: input.model ?? '', clip: input.clip ?? '' }
}

export function motionSourceInput(source: MotionSource): MotionSourceInput {
  if (source.kind === 'own') return { own: source.name }
  if (source.kind === 'library') return { library: source.name }
  if (source.kind === 'file') return { file: source.path }
  return { model: source.model, clip: source.clip }
}

/** One string per source: what a list keys a source by, and two sources compare by. */
export const sourceKey = (source: MotionSource): string => JSON.stringify(source)
