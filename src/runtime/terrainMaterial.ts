import type { Material, Texture } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { GroundPaint } from '@/shared/domain/groundPaint'
import { GROUND_MATERIAL_CHANNELS, type GroundMaterialLayer, type ReliefLayer } from '@/model/world'
import type { AssetSource } from './build'
import type { TerrainFiles } from './terrainFiles'

/**
 * A terrain's look: one material for all its chunks. Ported from AI Desktop Studio's
 * `reliefGroundMaterial.ts` and `reliefSplatShader.ts`, where three.js gets a patched shader; the
 * engine has a material graph instead, so the four ground materials are blended by a graph that
 * samples the weights picture (normalised, all-zero = the first material, as the studio does).
 *
 * - no ground material: a plain matte surface;
 * - materials and no weights: the first albedo alone (the studio's single-material path);
 * - materials and weights: the splat graph. The weights are a data texture the brush writes in
 *   place (`paint`), so a stroke repaints without a new texture or a new program.
 *
 * In the editor the vertex colours carry the painted-mask tint, multiplied into the colour.
 */

const PLAIN_COLOR = '#b8c4d6'
const ROUGHNESS = 0.9

export type TerrainMaterial = {
  material: Material
  /** Writes painted weights into the live texture; false when this terrain has no splat. */
  paint(paint: GroundPaint): boolean
  dispose(): void
}

type MaterialHost = {
  engine: Engine
  assets: AssetSource
  files: TerrainFiles
  /** The editor tints painted masks through vertex colours. */
  tint: boolean
  onReady(): void
  warn(text: string): void
}

/** What decides the material: the files it reads, in channel order. */
export function groundSignature(layer: ReliefLayer): string {
  return [
    layer.groundWeights?.assetId ?? '',
    ...orderedLayers(layer.groundMaterials).flatMap(item => [
      item.channel,
      item.albedo.assetId,
      item.normal?.assetId ?? '',
    ]),
  ].join('|')
}

export function createTerrainMaterial(host: MaterialHost, layer: ReliefLayer): TerrainMaterial {
  const { engine } = host
  const material = engine.material.meshStandard({
    color: PLAIN_COLOR,
    roughness: ROUGHNESS,
    metalness: 0,
    vertexColors: host.tint,
  })
  const owned: Texture[] = []
  let weights: { texture: Texture; pixels: Uint8Array; width: number; height: number } | null = null
  let disposed = false

  const layers = orderedLayers(layer.groundMaterials)
  const first = layers[0]
  if (first && !layer.groundWeights) void single(first)
  if (first && layer.groundWeights) void splat(layer.groundWeights.assetId)

  async function texture(path: string): Promise<Texture> {
    const loaded = await engine.loader.texture(await host.assets.url(path))
    owned.push(loaded)
    return loaded
  }

  async function single(albedo: GroundMaterialLayer): Promise<void> {
    try {
      const map = await texture(albedo.albedo.assetId)
      if (disposed) return
      material.color = engine.math.color('#ffffff')
      // `map` is a colour-map slot of every material kind; its parameter type does not list it.
      ;(material as Material & { map: Texture | null }).map = map
      host.onReady()
    } catch (error) {
      host.warn(`terrain ground ${albedo.albedo.assetId} could not be read (${String(error)})`)
    }
  }

  async function splat(weightsPath: string): Promise<void> {
    try {
      const [paint, ...albedos] = await Promise.all([
        host.files.loadGroundPaint(weightsPath),
        ...layers.map(item => texture(item.albedo.assetId)),
      ])
      if (disposed) return
      const pixels = Uint8Array.from(paint.pixels)
      const live = engine.texture.data(pixels, paint.width, paint.height, 'rgba')
      owned.push(live)
      // Built before the material changes: a graph the engine refuses leaves the plain colour.
      const graph = splatGraph(engine, live, layers, albedos, host.tint)
      weights = { texture: live, pixels, width: paint.width, height: paint.height }
      material.color = engine.math.color('#ffffff')
      material.graph = graph
      host.onReady()
    } catch (error) {
      host.warn(`terrain ground weights ${weightsPath} could not be shown (${String(error)})`)
    }
  }

  return {
    material,
    paint(paint) {
      if (!weights || paint.width !== weights.width || paint.height !== weights.height) return false
      weights.pixels.set(paint.pixels)
      weights.texture.needsUpdate = true
      return true
    },
    dispose() {
      disposed = true
      for (const one of owned) one.dispose()
      material.dispose()
    },
  }
}

/**
 * Σ albedo_i × weight_i over the weights normalised to one; where no channel holds anything, the
 * first material, as the studio's shader reads it.
 */
function splatGraph(
  engine: Engine,
  weights: Texture,
  layers: readonly GroundMaterialLayer[],
  albedos: readonly Texture[],
  tint: boolean,
) {
  const g = engine.material.graph('surface')
  const rgba = g.channel(g.textureSample(weights), 'rgba')
  const sum = g.dot(rgba, g.constant(1, 1, 1, 1))
  const share = g.divide(1, g.max(sum, 1e-4))
  // 1 where no channel holds anything, 0 elsewhere: the red channel's material takes it.
  const none = g.subtract(1, g.clamp(g.multiply(sum, 1e4)))
  const fallback = albedos[0]
  let color = g.constant(0, 0, 0)
  for (const channel of GROUND_MATERIAL_CHANNELS) {
    const index = layers.findIndex(item => item.channel === channel)
    const albedo = albedos[index] ?? fallback
    if (!albedo) continue
    const own = g.multiply(g.channel(rgba, channel), share)
    const weight = channel === 'r' ? g.add(own, none) : own
    const sample = g.channel(g.textureSample(albedo), 'rgb')
    color = g.add(color, g.multiply(sample, weight))
  }
  g.output('baseColor', tint ? g.multiply(color, g.channel(g.vertexColor(), 'rgb')) : color)
  g.output('roughness', g.constant(ROUGHNESS))
  return g
}

function orderedLayers(layers: readonly GroundMaterialLayer[]): readonly GroundMaterialLayer[] {
  return GROUND_MATERIAL_CHANNELS.flatMap(channel => {
    const found = layers.find(candidate => candidate.channel === channel)
    return found ? [found] : []
  })
}
