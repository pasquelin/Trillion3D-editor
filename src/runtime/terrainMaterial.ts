import type { Material, Pin, Texture } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { GroundPaint } from '@/shared/domain/groundPaint'
import { GROUND_MATERIAL_CHANNELS, type GroundMaterialLayer, type ReliefLayer } from '@/model/world'
import type { AssetSource } from './build'
import type { TerrainFiles } from './terrainFiles'

type Graph = ReturnType<Engine['material']['graph']>

/**
 * A terrain's look: one material the engine's terrain dresses all its components in. Ported from
 * AI Desktop Studio's `reliefGroundMaterial.ts` and `reliefSplatShader.ts`, where three.js gets a
 * patched shader; the engine has a material graph instead, so the four ground materials are
 * blended by a graph that samples the weights picture (normalised, all-zero = the first material,
 * as the studio does).
 *
 * - no ground material: a plain matte surface;
 * - materials and no weights: the first albedo alone (the studio's single-material path);
 * - materials and weights: the splat graph. The weights are a data texture the brush writes in
 *   place (`paint`), so a stroke repaints without a new texture or a new program.
 *
 * Every picture is read where the point stands over the terrain (`worldPosition`), stretched once
 * over it as the studio's mesh coordinates read it: a component's own coordinates span only
 * itself. In the editor the painted-mask tint is a picture of one texel a sample, multiplied in.
 * Where the terrain lies and its tint are parameters of the graph (`place`): a terrain moved,
 * resized or of another resolution keeps its look, nothing read again.
 */

const PLAIN_COLOR = '#b8c4d6'
const ROUGHNESS = 0.9

export type TerrainMaterial = {
  material: Material
  /** Writes painted weights into the live texture; false when this terrain has no splat. */
  paint(paint: GroundPaint): boolean
  /** Where the terrain lies, and its tint picture: its graph's parameters, set again. */
  place(span: Span, tint: TerrainTint | null): void
  dispose(): void
}

/** A picture of one texel a sample of the terrain, its colour multiplied into the ground's. */
export type TerrainTint = { texture: Texture; width: number; height: number }

type MaterialHost = {
  engine: Engine
  assets: AssetSource
  files: TerrainFiles
  /** The editor's tint of the painted masks and the region; none in a game. */
  tint: TerrainTint | null
  onReady(): void
  warn(text: string): void
}

/** Where the terrain lies: the pictures are stretched over it. */
type Span = Pick<ReliefLayer, 'origin' | 'size'>

/** The graph's parameters: the terrain's origin and size (x, z each), its tint and its size. */
const ORIGIN = 'terrainOrigin'
const SIZE = 'terrainSize'
const TINT = 'terrainTint'
const TINT_SIZE = 'terrainTintSize'

/** Where the graph reads them from, as they stand. */
type Placement = { span: Span; tint: TerrainTint | null }

/** What a ground of materials reads: its albedos, and the weights picture that blends them. */
type Ground = {
  albedos: readonly Texture[]
  weights?: Texture
  layers?: readonly GroundMaterialLayer[]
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
  })
  const placement: Placement = { span: layer, tint: host.tint }
  const owned: Texture[] = []
  let weights: { texture: Texture; pixels: Uint8Array; width: number; height: number } | null = null
  let disposed = false
  let graph: Graph | null = null

  // The editor's tint over the plain colour, until a ground of materials brings its own graph; a
  // graph the engine refuses leaves the plain colour, untinted.
  if (host.tint) {
    try {
      dress(groundGraph(engine, placement, null))
    } catch (error) {
      host.warn(`terrain tint refused (${String(error)})`)
    }
  }

  const layers = orderedLayers(layer.groundMaterials)
  const first = layers[0]
  if (first && !layer.groundWeights) void single(first)
  if (first && layer.groundWeights) void splat(layer.groundWeights.assetId)

  /** The graph's colour alone: white under it, as the studio's splat path sets. */
  function dress(next: Graph) {
    graph = next
    material.color = engine.math.color('#ffffff')
    material.graph = next
  }

  async function texture(path: string): Promise<Texture> {
    const loaded = await engine.loader.texture(await host.assets.url(path))
    owned.push(loaded)
    return loaded
  }

  async function single(albedo: GroundMaterialLayer): Promise<void> {
    try {
      const map = await texture(albedo.albedo.assetId)
      if (disposed) return
      // Built before the material changes: a graph the engine refuses leaves the plain colour.
      dress(groundGraph(engine, placement, { albedos: [map] }))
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
      const made = groundGraph(engine, placement, { albedos, weights: live, layers })
      weights = { texture: live, pixels, width: paint.width, height: paint.height }
      dress(made)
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
    place(span, tint) {
      placement.span = span
      placement.tint = tint
      if (graph) setPlacement(graph, placement)
    },
    dispose() {
      disposed = true
      for (const one of owned) one.dispose()
      material.dispose()
    },
  }
}

/**
 * The ground's colour: Σ albedo_i × weight_i over the weights normalised to one, where no channel
 * holds anything the first material, as the studio's shader reads it; one albedo alone; or the
 * plain colour. Times the editor's tint where it has one.
 */
function groundGraph(engine: Engine, placement: Placement, ground: Ground | null) {
  const g = engine.material.graph('surface')
  const { span, tint } = placement
  const uv = g.divide(
    g.subtract(planeOf(g), pairParameter(g, ORIGIN, span.origin)),
    pairParameter(g, SIZE, span.size),
  )
  const color = ground ? groundColor(g, uv, ground) : plainColor(engine, g)
  if (!tint) {
    g.output('baseColor', color)
  } else {
    const size = pairParameter(g, TINT_SIZE, { x: tint.width, z: tint.height })
    const sample = g.textureSample(tint.texture, { uv: texelUv(g, uv, size), name: TINT })
    g.output('baseColor', g.multiply(color, g.channel(sample, 'rgb')))
  }
  g.output('roughness', g.constant(ROUGHNESS))
  return g
}

/**
 * A pair (x, z) as a parameter of the graph, two numbers wide: a vector parameter holds three
 * whatever it is given (a mask of a fourth is refused), so its first two are read.
 */
const pairParameter = (g: Graph, name: string, pair: { x: number; z: number }): Pin =>
  g.componentMask(g.vectorParameter(name, [pair.x, pair.z]), 'rg')

/** `placement` written into `graph`'s parameters: read at the next image, nothing built again. */
function setPlacement(graph: Graph, placement: Placement): void {
  const { span, tint } = placement
  graph.set(ORIGIN, [span.origin.x, span.origin.z])
  graph.set(SIZE, [span.size.x, span.size.z])
  if (!tint) return
  graph.set(TINT, tint.texture)
  graph.set(TINT_SIZE, [tint.width, tint.height])
}

function groundColor(g: Graph, uv: Pin, ground: Ground): Pin {
  const { albedos, weights, layers } = ground
  const fallback = albedos[0]
  if (!weights || !layers || !fallback) {
    return fallback ? g.channel(g.textureSample(fallback, { uv }), 'rgb') : g.constant(1, 1, 1)
  }
  const rgba = g.channel(g.textureSample(weights, { uv }), 'rgba')
  const sum = g.dot(rgba, g.constant(1, 1, 1, 1))
  const share = g.divide(1, g.max(sum, 1e-4))
  // 1 where no channel holds anything, 0 elsewhere: the red channel's material takes it.
  const none = g.subtract(1, g.clamp(g.multiply(sum, 1e4)))
  let color = g.constant(0, 0, 0)
  for (const channel of GROUND_MATERIAL_CHANNELS) {
    const index = layers.findIndex(item => item.channel === channel)
    const albedo = albedos[index] ?? fallback
    const own = g.multiply(g.channel(rgba, channel), share)
    const weight = channel === 'r' ? g.add(own, none) : own
    const sample = g.channel(g.textureSample(albedo, { uv }), 'rgb')
    color = g.add(color, g.multiply(sample, weight))
  }
  return color
}

/** The plain colour as the graph multiplies it: the material's `color`, linear. */
function plainColor(engine: Engine, g: Graph): Pin {
  const { r, g: green, b } = engine.math.color(PLAIN_COLOR)
  return g.constant(r, green, b)
}

/** Where the point shaded stands over the ground: its world x and z. */
function planeOf(g: Graph): Pin {
  const at = g.worldPosition()
  return g.appendVector(g.componentMask(g.channel(at, 'rgb'), 'r'), g.channel(at, 'b'))
}

/** `uv` over a picture of one texel a sample, `size` texels: sample i at the middle of texel i. */
function texelUv(g: Graph, uv: Pin, size: Pin): Pin {
  return g.divide(g.add(g.multiply(uv, g.subtract(size, 1)), 0.5), size)
}

function orderedLayers(layers: readonly GroundMaterialLayer[]): readonly GroundMaterialLayer[] {
  return GROUND_MATERIAL_CHANNELS.flatMap(channel => {
    const found = layers.find(candidate => candidate.channel === channel)
    return found ? [found] : []
  })
}
