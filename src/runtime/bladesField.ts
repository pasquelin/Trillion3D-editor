import type { Terrain, TerrainGrass, TerrainGrassOptions, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { GrassBladesVariety, GrassType } from '@/model/foliage'
import { messageOf } from '@shared/guards'

/**
 * The grass's blades, the engine's to grow and draw (`terrain.grass`, a variety of `blades`): no
 * copy placed on the CPU, nothing kept by the editor but the handle each grass type's blades have
 * on each terrain, let go and grown again whenever what they were grown from changes. The grass of
 * models stays `grassField.ts`'s.
 */

/** A terrain drawn, with the names of the paint layers it was made with (`engineGround`). */
export type BladesTerrain = { id: string; terrain: Terrain; layers: readonly string[] }

/** One variety of blades as the engine takes it: its `heightLayer` only where the terrain paints it. */
function engineBlades(variety: GrassBladesVariety, layers: readonly string[]) {
  const { kind: _kind, blades, enableDensityScaling, ...rest } = variety
  const { heightLayer, ...shape } = blades
  return {
    ...rest,
    blades: heightLayer !== undefined && layers.includes(heightLayer) ? blades : shape,
    ...(enableDensityScaling === undefined ? {} : { enableDensityScaling }),
  }
}

/**
 * What `terrain.grass` is given for `grass`'s blades on a terrain made with the paint layers
 * `layers` (each named by its channel, `engineGround`): null where it grows none there — the type
 * hidden, its layer not among the terrain's, or no variety of blades. Its name is the type's id,
 * which seeds the blades: two types on one layer grow apart.
 */
export function bladesOptions(
  grass: GrassType,
  layers: readonly string[],
): TerrainGrassOptions | null {
  if (!grass.enabled || !layers.includes(grass.layer)) return null
  const varieties = grass.varieties.flatMap(variety =>
    variety.kind === 'blades' ? [engineBlades(variety, layers)] : [],
  )
  if (varieties.length === 0) return null
  return {
    layer: grass.layer,
    name: grass.id,
    varieties,
    enableDensityScaling: grass.enableDensityScaling,
  }
}

export type BladesFieldHost = {
  engine: Engine
  world: World
  /** Something new to draw: blades grown. */
  onChange(): void
  warn(text: string): void
}

/** One type's blades on one terrain: asked for, then held until let go. */
type Grown = { terrain: Terrain; key: string; node: TerrainGrass | null; gone: boolean }

/**
 * The blades of a level's grass types over its terrains: `sync` takes the terrains drawn and the
 * types as they change, and grows again only the pairs whose terrain or options changed.
 */
export function createBladesField(host: BladesFieldHost) {
  const grown = new Map<string, Grown>()

  const letGo = (held: Grown) => {
    held.gone = true
    held.node?.dispose()
    held.node = null
  }

  const grow = (terrain: Terrain, options: TerrainGrassOptions, key: string): Grown => {
    const held: Grown = { terrain, key, node: null, gone: false }
    host.engine.terrain.grass(host.world, terrain, options).then(
      node => {
        // Let go while it grew: what landed goes at once.
        if (held.gone) return node.dispose()
        held.node = node
        host.onChange()
      },
      error => {
        if (!held.gone) host.warn(`grass ${options.name ?? options.layer}: ${messageOf(error)}`)
      },
    )
    return held
  }

  return {
    sync(terrains: readonly BladesTerrain[], grass: readonly GrassType[]) {
      // Each pair's options, by what they say: the same ones grow nothing again.
      const wanted = new Map<
        string,
        { terrain: Terrain; options: TerrainGrassOptions; key: string }
      >()
      for (const { id, terrain, layers } of terrains)
        for (const type of grass) {
          const options = bladesOptions(type, layers)
          if (options)
            wanted.set(`${id}\n${type.id}`, { terrain, options, key: JSON.stringify(options) })
        }
      for (const [pair, held] of grown) {
        const next = wanted.get(pair)
        if (next && next.terrain === held.terrain && next.key === held.key) continue
        letGo(held)
        grown.delete(pair)
      }
      for (const [pair, { terrain, options, key }] of wanted)
        if (!grown.has(pair)) grown.set(pair, grow(terrain, options, key))
    },
    dispose() {
      for (const held of grown.values()) letGo(held)
      grown.clear()
    },
  }
}

export type BladesField = ReturnType<typeof createBladesField>
