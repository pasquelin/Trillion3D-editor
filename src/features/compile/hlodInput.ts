import { z } from 'zod'
import { JsonValue } from '@/model/level'
import { withoutKey } from '@shared/collections'
import {
  ancestorsOf,
  gridName,
  gridsOf,
  layerName,
  layersOf,
  renameGrid,
  renameLayer,
  sameGrid,
  withLayers,
  type HlodLayer,
  type ObjectPatch,
  type Options,
  type PartitionGrid,
} from './hlodModel'
import { OFFERED_PRESETS } from './loadingDistances'
import { compilerFields } from './options'

/**
 * What a model's actions take of its HLOD layers, and a model's and a scene's of grids and one
 * element's settings, with the compiler's own rules for them, checked before anything is written.
 * The element's settings are written under the engine's names (`withObjectSettings`).
 */

export const LayersInput = z
  .array(z.record(z.string(), JsonValue))
  .describe(
    'e.g. [{ "name": "hlod0", "builder": "instanced", "parent": "hlod1" }, { "name": "hlod1", "builder": "merge" }]',
  )

export const GridsInput = z
  .array(z.record(z.string(), JsonValue))
  .describe(
    'e.g. [{ "cellSize": 128, "loadingRange": 256 }, { "name": "Far", "cellSize": 1024, "loadingRange": 4096 }]',
  )

const DRAW_DISTANCE = z
  .union([
    z.literal(false),
    z.object({
      min: z.number().min(0).nullable().optional().describe('Not drawn nearer than this, metres'),
      max: z.number().min(0).nullable().optional().describe('Not drawn farther than this, metres'),
    }),
  ])
  .nullable()
  .optional()
  .describe(
    'Its draw distances in metres: an end named changes and the other stays, null takes that end away. false draws it at every distance, null is the default',
  )

/** One element's settings: a value sets it, null takes it back to the default. */
export const ElementSettingsInput = {
  hlodLayer: z.string().nullable().optional(),
  includeInHlod: z.boolean().nullable().optional(),
  keepAsInstance: z.boolean().nullable().optional(),
  spatiallyLoaded: z
    .boolean()
    .nullable()
    .optional()
    .describe('false: loaded with the scene and always drawn; true: streamed by its cell'),
  runtimeGrid: z
    .string()
    .nullable()
    .optional()
    .describe(
      `The grid it loads on, which sets how far: a grid's name, or a preset distance made into a grid if none holds it yet (${OFFERED_PRESETS.map(preset => `${preset.name} ${preset.range} m`).join(', ')}); null for the first grid`,
    ),
  drawDistance: DRAW_DISTANCE,
  farField: z.boolean().nullable().optional(),
}

/** The builders the engine's schema allows a layer, read from it. */
export async function hlodBuilders(): Promise<string[]> {
  const fields = await compilerFields()
  const builder = fields.hlod?.properties?.layers?.items?.properties?.builder
  return (builder?.enum ?? []).filter(value => typeof value === 'string')
}

export async function checkLayers(layers: readonly HlodLayer[]): Promise<void> {
  const allowed = await hlodBuilders()
  const seen = new Set<string>()
  for (const layer of layers) {
    const name = layerName(layer)
    if (!name.trim()) throw new Error('Every HLOD layer needs a name')
    if (seen.has(name)) throw new Error(`Two HLOD layers are named ${name}`)
    seen.add(name)
    if (typeof layer.builder !== 'string' || !allowed.includes(layer.builder))
      throw new Error(`Layer ${name}: builder must be one of ${allowed.join(', ')}`)
  }
  for (const layer of layers)
    if (layer.parent !== undefined && layer.parent !== null && typeof layer.parent !== 'string')
      throw new Error(`Layer ${layerName(layer)}: parent must name another layer`)
}

const looping = (layers: readonly HlodLayer[]) =>
  layers.map(layerName).filter(name => ancestorsOf(layers, name).includes(name))

/** The compiler's rule for a grid's name (the-partitions-grids.md). */
export function checkGrids(grids: readonly PartitionGrid[]): void {
  const seen = new Set<string>()
  grids.forEach((grid, at) => {
    const name = gridName(grid, at)
    if (!name.trim()) throw new Error(`Grid ${at + 1} needs a name: only the first may go without`)
    if (/[:.]/.test(name)) throw new Error(`Grid name ${name} may hold neither : nor .`)
    const folded = name.toLowerCase()
    if (seen.has(folded)) throw new Error(`Two grids are named ${name} (case does not count)`)
    seen.add(folded)
  })
}

/** `options` with these layers, the default among them; no layer and no default: no HLOD at all. */
export function withCheckedLayers(
  options: Options,
  layers: readonly HlodLayer[],
  fallback?: string | null,
): Options {
  const listed = layers.map(layerName)
  if (typeof fallback === 'string' && !listed.includes(fallback))
    throw new Error(`default ${fallback} is none of the layers listed`)
  // Of parents, only what this edit writes is refused: one already wrong in what is stored, which
  // no check saw, must not stop every other edit, nor its own repair. A parent just taken off the
  // list is let go of (`withLayers`); one that never was is a mistake.
  const stored = layersOf(options)
  const known = new Set<JsonValue | undefined>([
    ...listed,
    ...stored.flatMap(layer => [layerName(layer), layer.parent]),
  ])
  for (const layer of layers)
    if (typeof layer.parent === 'string' && !known.has(layer.parent))
      throw new Error(
        `Layer ${layerName(layer)}: parent must name another layer (${listed.join(', ')})`,
      )
  const loops = looping(stored)
  const loop = looping(layers).find(name => !loops.includes(name))
  if (loop) throw new Error(`Layer ${loop}: its parents come back to it`)
  return layers.length === 0 && !fallback
    ? withoutKey(withLayers(options, [], null), 'hlod')
    : withLayers(options, layers, fallback)
}

export function withLayerRenamed(options: Options, from: string, to: string): Options {
  const known = layersOf(options).map(layerName)
  if (!known.includes(from)) throw new Error(`No HLOD layer ${from} (${known.join(', ')})`)
  if (!to.trim()) throw new Error('Every HLOD layer needs a name')
  if (known.includes(to) && to !== from) throw new Error(`A layer is already named ${to}`)
  return renameLayer(options, from, to)
}

export function withGridRenamed(options: Options, from: string, to: string): Options {
  const grids = gridsOf(options).map(gridName)
  if (!grids.some(grid => sameGrid(grid, from)))
    throw new Error(`No grid ${from} (${grids.join(', ')})`)
  const next = renameGrid(options, from, to)
  checkGrids(gridsOf(next))
  return next
}

/** What holds the layers and grids, as a refusal names it and says how to make them. */
export type PartitionOwner = { word: string; setLayers: string; setGrids: string }

/** Refuses a layer or a grid `options` does not hold, before an element is put in it. */
export function checkElementTargets(
  options: Options,
  patch: ObjectPatch,
  owner: PartitionOwner,
): void {
  const layers = layersOf(options).map(layerName)
  if (typeof patch.hlodLayer === 'string' && !layers.includes(patch.hlodLayer))
    throw new Error(
      `${patch.hlodLayer} is none of this ${owner.word}'s HLOD layers (${layers.join(', ') || `none: ${owner.setLayers} makes them`})`,
    )
  const grids = gridsOf(options).map(gridName)
  const grid = patch.runtimeGrid
  if (typeof grid === 'string' && !grids.some(one => sameGrid(one, grid)))
    throw new Error(
      `${grid} is none of this ${owner.word}'s grids (${grids.join(', ') || `none: ${owner.setGrids} makes them`})`,
    )
}
