import type { Material, Pin, Terrain, Texture, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { ReliefLayer } from '@/model/world'
import type { AssetSource } from './build'
import { orderedLayers } from './groundLayers'
import { underWay } from './worldWork'

type Graph = ReturnType<Engine['material']['graph']>

/**
 * A terrain's look: one material the engine's terrain dresses all its components in. The ground's
 * materials are the terrain's own layers (`TerrainOptions.layers`), which the engine blends by the
 * weights it holds (`terrain.blendLayers`); the editor writes those weights (`terrainSurface.ts`),
 * all-zero = the first material, as the studio does.
 *
 * - no ground material: a plain matte surface;
 * - ground materials: the albedos blended by the terrain's weights, once the pictures are read
 *   and a terrain is in (`attach`) — its layers are what the blend reads.
 *
 * Every albedo is read where the point stands over the terrain (`worldPosition`), stretched once
 * over it as the studio's mesh coordinates read it: a component's own coordinates span only
 * itself. In the editor the painted-mask tint is a picture of one texel a sample, multiplied in.
 * Where the terrain lies and its tint are parameters of the graph (`place`): a terrain moved,
 * resized or of another resolution keeps its look, nothing read again.
 */

const PLAIN_COLOR = '#b8c4d6'
const ROUGHNESS = 0.9

export type TerrainMaterial = {
  material: Material
  /** The terrain wearing it: its layers are what the blend reads. Called again for another one. */
  attach(terrain: Terrain, key: string): void
  /** Where the terrain lies, and its tint picture: its graph's parameters, set again. */
  place(span: Span, tint: TerrainTint | null): void
  dispose(): void
}

/** A picture of one texel a sample of the terrain, its colour multiplied into the ground's. */
export type TerrainTint = { texture: Texture; width: number; height: number }

type MaterialHost = {
  engine: Engine
  /** The world that waits for its pictures (`worldSettled`). */
  world: World
  assets: AssetSource
  /** The editor's tint of the painted masks and the region; none in a game. */
  tint: TerrainTint | null
  onReady(): void
  /** The look cannot be shown (its pictures unread, its graph refused): the caller lets it go. */
  onFailed?(): void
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

/** What a ground of materials reads: its albedos, and the terrain whose layers they are. */
type Ground = { albedos: readonly Texture[]; terrain: Terrain }

/** What decides the material: the albedo files it reads, in channel order. */
export function groundSignature(layer: ReliefLayer): string {
  return orderedLayers(layer.groundMaterials)
    .flatMap(item => [item.channel, item.albedo.assetId, item.normal?.assetId ?? ''])
    .join('|')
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
  let disposed = false
  let graph: Graph | null = null
  let albedos: Texture[] | null = null
  let terrain: Terrain | null = null
  // The key of the terrain's layers (`EngineGround.key`): another key, another graph.
  let key = ''
  // The key of the layers the graph was last tried for: other layers, another graph. A key the
  // engine refused is not tried again (the plain colour shows); it is said once.
  let tried: string | null = null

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
  if (layers.length > 0) underWay(host.world, load())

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

  async function load(): Promise<void> {
    try {
      const read = await Promise.all(layers.map(item => texture(item.albedo.assetId)))
      if (disposed) return
      albedos = read
      ground()
    } catch (error) {
      host.warn(`terrain ground could not be read (${String(error)})`)
      host.onFailed?.()
    }
  }

  /** The blend of the albedos, once the pictures and a terrain are both in. */
  function ground(): void {
    if (disposed || !albedos || !terrain) return
    if (tried === key) return
    tried = key
    try {
      // Built before the material changes: a graph the engine refuses changes nothing.
      dress(groundGraph(engine, placement, { albedos, terrain }))
      // The components wear an instance holding their weights: dressed again by the new graph.
      terrain.material = material
    } catch (error) {
      host.warn(`terrain ground could not be shown (${String(error)})`)
      host.onFailed?.()
      // A look let go has nothing to show; one worn falls back to the plain colour on the terrain.
      if (disposed) return
      try {
        dress(groundGraph(engine, placement, null))
        terrain.material = material
      } catch (fallback) {
        host.warn(`terrain plain colour refused (${String(fallback)})`)
      }
      return
    }
    host.onReady()
  }

  return {
    material,
    attach(next, nextKey) {
      // One layer a material, by channel: a terrain of other layers is the old one, about to be
      // replaced, and the next to land is the one this look blends for.
      // The blend reads only the terrain's layers (`blendLayers`) and names its weights' texture
      // parameters, never the instance: a new terrain of the same layers keeps the graph.
      if (
        next.layers.length !== layers.length ||
        next.layers.some((one, index) => one.name !== layers[index]?.channel)
      )
        return
      terrain = next
      key = nextKey
      ground()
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
 * The ground's colour: the albedos blended by the terrain's weights (`terrain.blendLayers`), or the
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

/** The albedos blended, a mask's left out at its rank: it is never drawn, its picture never read. */
function groundColor(g: Graph, uv: Pin, { albedos, terrain }: Ground): Pin {
  const { layers } = terrain
  return terrain.blendLayers(
    g,
    albedos.map((albedo, rank) =>
      layers[rank]?.mask ? undefined : g.channel(g.textureSample(albedo, { uv }), 'rgb'),
    ),
  )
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
