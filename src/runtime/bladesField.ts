import type {
  GrassBladesChanges,
  GrassVariety,
  Terrain,
  TerrainGrass,
  TerrainGrassOptions,
  World,
} from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { GrassBladesVariety, GrassType } from '@/model/foliage'
import { messageOf } from '@shared/guards'
import { underWay } from './worldWork'

/**
 * The grass's blades, the engine's to grow and draw (`terrain.grass`, a variety of `blades`): no
 * copy placed on the CPU, nothing kept by the editor but the handle each grass type's blades have
 * on each terrain. A change of a variety's own fields — its shape, colours, light, density,
 * distances, shadows, height layer — reaches the blades grown live (`TerrainGrass.setVariety`), so
 * a slider drags smoothly; another layer, terrain, grass-wide scaling or count of varieties lets
 * them go and grows them again. The grass of models stays `grassField.ts`'s.
 */

/** A terrain drawn, with the names of the paint layers it was made with (`engineGround`). */
export type BladesTerrain = { id: string; terrain: Terrain; layers: readonly string[] }

/**
 * One variety of blades as the engine takes it: its `heightLayer` only where the terrain paints it;
 * every blade drawn, whatever the quality, where `allDrawn` says so.
 */
function engineBlades(variety: GrassBladesVariety, layers: readonly string[], allDrawn: boolean) {
  const { kind: _kind, blades, enableDensityScaling, ...rest } = variety
  const { heightLayer, ...shape } = blades
  const scaling = allDrawn ? false : enableDensityScaling
  return {
    ...rest,
    blades: heightLayer !== undefined && layers.includes(heightLayer) ? blades : shape,
    ...(scaling === undefined ? {} : { enableDensityScaling: scaling }),
  }
}

/**
 * What `terrain.grass` is given for `grass`'s blades on a terrain made with the paint layers
 * `layers` (each named by its channel, `engineGround`): null where it grows none there — the type
 * hidden, its layer not among the terrain's, or no variety of blades. Its name is the type's id,
 * which seeds the blades: two types on one layer grow apart. `allDrawn`, the Foliage mode painting
 * them: every variety at its own density, none thinned by the quality, as the copies are
 * (`ALL_DRAWN`) — said by each variety, which the blades take live, the grass's own word kept.
 */
export function bladesOptions(
  grass: GrassType,
  layers: readonly string[],
  allDrawn = false,
): TerrainGrassOptions | null {
  if (!grass.enabled || !layers.includes(grass.layer)) return null
  const varieties = grass.varieties.flatMap(variety =>
    variety.kind === 'blades' ? [engineBlades(variety, layers, allDrawn)] : [],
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

/**
 * One type's blades on one terrain: asked for, then held until let go. `frame` is what only a
 * growth changes; `applied`, the options the blades hold now; `wanted`, the latest asked for, which
 * a variety's own change brings them to once they have landed; `refused`, the options the engine
 * refused to grow, which only other options are grown again for.
 */
type Grown = {
  terrain: Terrain
  frame: string
  node: TerrainGrass | null
  gone: boolean
  refused: string | null
  applied: TerrainGrassOptions
  wanted: TerrainGrassOptions
}

/** What `setVariety` cannot change, the grass's own: another one grows the blades again. */
const frameOf = ({ layer, name, enableDensityScaling, varieties }: TerrainGrassOptions) =>
  JSON.stringify({ layer, name, enableDensityScaling, count: varieties.length })

/**
 * `variety` as a change of the one the blades hold: every field given, and the two a variety may
 * leave out given as `undefined`, which puts back the default (the type's scaling, no height layer).
 */
function changesOf(variety: GrassVariety): GrassBladesChanges {
  if (!('blades' in variety)) throw new Error('a variety of copies is grown, never changed live')
  return {
    enableDensityScaling: undefined,
    ...variety,
    blades: { heightLayer: undefined, ...variety.blades },
  }
}

/**
 * The blades of a level's grass types over its terrains: `sync` takes the terrains drawn and the
 * types as they change; a pair whose varieties alone changed is changed live, and only one whose
 * terrain or grass changed is grown again.
 */
export function createBladesField(host: BladesFieldHost) {
  const grown = new Map<string, Grown>()

  const letGo = (held: Grown) => {
    held.gone = true
    held.node?.dispose()
    held.node = null
  }

  /** The blades landed brought to what was last asked, variety by variety, live. */
  const bring = (held: Grown) => {
    const { node, applied, wanted } = held
    if (!node || applied === wanted) return
    const varieties = [...applied.varieties]
    let changed = false
    wanted.varieties.forEach((variety, index) => {
      if (JSON.stringify(variety) === JSON.stringify(applied.varieties[index])) return
      try {
        node.setVariety(index, changesOf(variety))
        varieties[index] = variety
        changed = true
      } catch (error) {
        host.warn(`grass ${wanted.name ?? wanted.layer}: ${messageOf(error)}`)
      }
    })
    // A refused variety stays as it was, and is asked again by the next change.
    held.applied = { ...wanted, varieties }
    if (changed) host.onChange()
  }

  const grow = (pair: string, terrain: Terrain, options: TerrainGrassOptions): Grown => {
    const held: Grown = {
      terrain,
      frame: frameOf(options),
      node: null,
      gone: false,
      refused: null,
      applied: options,
      wanted: options,
    }
    const landing = host.engine.terrain
      .grass(host.world, terrain, options)
      .then(
        node => {
          // Let go while it grew: what landed goes at once.
          if (held.gone) return node.dispose()
          held.node = node
          // Changed while it grew: brought to the latest.
          bring(held)
          host.onChange()
        },
        error => {
          if (held.gone) return
          const refused = JSON.stringify(options)
          // Mended while it grew: the options last asked for grown at once, each refusal a sync's.
          if (JSON.stringify(held.wanted) !== refused) {
            letGo(held)
            grown.set(pair, grow(pair, terrain, held.wanted))
          } else {
            // Refused: grown again by the next sync that asks for other options, the field mended.
            held.refused = refused
          }
          host.warn(`grass ${options.name ?? options.layer}: ${messageOf(error)}`)
        },
      )
      .catch((error: unknown) =>
        host.warn(`grass ${options.name ?? options.layer}: ${messageOf(error)}`),
      )
    underWay(host.world, landing)
    return held
  }

  return {
    /** `allDrawn`: every blade drawn, whatever the quality (`bladesOptions`). */
    sync(terrains: readonly BladesTerrain[], grass: readonly GrassType[], allDrawn = false) {
      const wanted = new Map<string, { terrain: Terrain; options: TerrainGrassOptions }>()
      for (const { id, terrain, layers } of terrains)
        for (const type of grass) {
          const options = bladesOptions(type, layers, allDrawn)
          if (options) wanted.set(`${id}\n${type.id}`, { terrain, options })
        }
      for (const [pair, held] of grown) {
        const next = wanted.get(pair)
        if (next && next.terrain === held.terrain) {
          // Refused: the same options again would be refused again.
          if (held.refused !== null) {
            if (JSON.stringify(next.options) === held.refused) continue
          } else if (frameOf(next.options) === held.frame) {
            held.wanted = next.options
            bring(held)
            continue
          }
        }
        letGo(held)
        grown.delete(pair)
      }
      for (const [pair, { terrain, options }] of wanted)
        if (!grown.has(pair)) grown.set(pair, grow(pair, terrain, options))
    },
    dispose() {
      for (const held of grown.values()) letGo(held)
      grown.clear()
    },
  }
}

export type BladesField = ReturnType<typeof createBladesField>
