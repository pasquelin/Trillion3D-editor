import {
  isThinTranslucentGraph,
  isWaterGraph,
  outputActive,
  type GraphOutput,
} from '#engine/packages/sdk-core/src/world/material/graph/outputs.ts'
import type { MaterialDesc } from '@/model/level'
import type { MaterialDomain, MaterialProperties } from '@/model/materialAsset'

/** What the sentence of a greyed output says: what makes the output dead. */
export type OutputWait = 'blend' | 'unlit' | 'translucent' | 'model'

export type OutputReading = {
  properties: MaterialProperties
  domain: MaterialDomain
  surface: Pick<MaterialDesc, 'kind' | 'transmission'>
  /** The outputs that hold a wire. */
  wired: ReadonlySet<string>
}

/** `outputs.ts`, `OPAQUE_PASS_OUTPUTS`: what the opaque and masked passes alone read. */
const OPAQUE_PASS: ReadonlySet<string> = new Set(['cloth', 'displacement', 'clearCoatBottomNormal'])

/**
 * What no light reads: dead on the unlit shading model, whose pixels lose their lit flag
 * (`pixelModel.ts`) and which no light, bounce or reflection reaches (`shadingReflects`). The base
 * colour is not among them: such a pixel still shows it, which is why the node previews draw their
 * unlit surface black (`useNodePreviews.ts`).
 */
const LIGHT_ONLY: ReadonlySet<string> = new Set([
  'metallic',
  'specular',
  'roughness',
  'normal',
  'ambientOcclusion',
  'subsurfaceColor',
  'anisotropy',
  'tangent',
  'clearCoat',
  'clearCoatRoughness',
  'cloth',
  'clearCoatBottomNormal',
])

/**
 * Whether an output of the material's own node is read, by the engine's rule (`outputActive`, which
 * `program.ts` compiles by), read as the engine reads a surface (`surfaceProgram.ts`, `programOf`):
 * null when it is, else what kills it.
 *
 * The output itself counts as wired, for what its wire would change: a water output is what makes
 * the surface water, and greyed until it is wired it could never make it.
 */
export function outputWait(
  output: string,
  { properties, domain, surface, wired }: OutputReading,
): OutputWait | null {
  if (domain === 'postProcess')
    return output === 'opacity' && !properties.blendableOutputAlpha ? 'blend' : null
  if (domain !== 'surface') return null
  if (output === 'shadingModel')
    return properties.shadingModel === 'fromMaterialExpression' ? null : 'model'
  const { blendMode, shadingModel } = properties
  // The mask is the material's own switch here: `masked` is what cuts it (`materialFiles.ts`).
  if (output === 'opacityMask' && blendMode !== 'masked') return 'blend'

  const outputs = Object.fromEntries([...wired, output].map(name => [name, true]))
  const water = isWaterGraph(outputs)
  const blended =
    blendMode === 'translucent' || blendMode === 'additive' || blendMode === 'modulate'
  const translucent = blended || water || (surface.transmission ?? 0) > 0
  // `basic` is the engine's unlit surface (`scene/host/prepared/materials.ts`).
  const lit = surface.kind !== 'basic'
  const read = outputActive('surface', output as GraphOutput /* the domain's own list */, {
    blend: blendMode === 'masked' ? 'mask' : blended ? 'blend' : 'opaque',
    lit,
    translucent,
    models: shadingModel === 'fromMaterialExpression' && wired.has('shadingModel'),
    water,
    thin: isThinTranslucentGraph(outputs),
  })
  if (!read) {
    if (!lit) return 'unlit'
    return translucent && OPAQUE_PASS.has(output) ? 'translucent' : 'blend'
  }
  return shadingModel === 'unlit' && LIGHT_ONLY.has(output) ? 'unlit' : null
}
