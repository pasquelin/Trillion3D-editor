import { settledWeightAt, type GroundPaint, type PaintLayers } from './groundPaint'
import { chunkLayout, packDeltas, type ReliefSculpt } from './relief'
import type { GroundMaterialChannel } from '@/model/world'
import { SCATTER_MASK_TEXELS } from './scatter'

export type PaintExtent = { origin: { x: number; z: number }; size: { x: number; z: number } }

/**
 * The weights of `channel`, settled among the terrain's `layers` as the drawing settles them, laid
 * over the scatter layer `target` as a painted mask; 0 where the picture does not reach.
 */
export function scatterMaskFromGroundPaint(
  paint: GroundPaint,
  source: PaintExtent,
  target: PaintExtent,
  grain: number,
  channel: GroundMaterialChannel,
  layers: PaintLayers,
): ReliefSculpt {
  const weights = new Float32Array(SCATTER_MASK_TEXELS * SCATTER_MASK_TEXELS)
  const last = SCATTER_MASK_TEXELS - 1
  for (let z = 0; z < SCATTER_MASK_TEXELS; z += 1) {
    const worldZ = target.origin.z + (z / last) * target.size.z
    const v = (worldZ - source.origin.z) / source.size.z
    if (v < 0 || v > 1) continue
    for (let x = 0; x < SCATTER_MASK_TEXELS; x += 1) {
      const worldX = target.origin.x + (x / last) * target.size.x
      const u = (worldX - source.origin.x) / source.size.x
      if (u < 0 || u > 1) continue
      weights[z * SCATTER_MASK_TEXELS + x] = settledWeightAt(
        paint,
        source,
        layers,
        channel,
        worldX,
        worldZ,
      )
    }
  }
  return packedWeights(weights, grain)
}

/**
 * Packed by `chunkLayout`, which is what every reader decodes with — chunks SHARE their edge, so
 * an inner one is `grain + 1` wide. Packing them `grain` wide sheared every row of the mask.
 */
function packedWeights(weights: Float32Array, grain: number): ReliefSculpt {
  const chunks: ReliefSculpt['chunks'][number][] = []
  const along = Math.ceil(SCATTER_MASK_TEXELS / grain)
  for (let row = 0; row < along; row += 1) {
    for (let column = 0; column < along; column += 1) {
      const layout = chunkLayout(column, row, SCATTER_MASK_TEXELS, SCATTER_MASK_TEXELS, grain)
      const chunk = new Float32Array(layout.width * layout.height)
      for (let z = 0; z < layout.height; z += 1) {
        const start = (layout.sampleZ + z) * SCATTER_MASK_TEXELS + layout.sampleX
        chunk.set(weights.subarray(start, start + layout.width), z * layout.width)
      }
      chunks.push({ column, row, payload: packDeltas(chunk) })
    }
  }
  return { chunks }
}
