import { z } from 'zod'
import { JsonValue } from '@/model/level'
import { withoutKey } from '@shared/collections'
import { buildersOf, LAYER_ITEM } from './compilerItems'
import {
  checkHlod,
  gridName,
  gridNamesOf,
  gridsOf,
  hasGrid,
  layerName,
  layersOf,
  loopsBack,
  renameGrid,
  renameLayer,
  STREAMING_OFF,
  streamingOff,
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
    z
      .object({
        min: z.number().min(0).nullable().optional().describe('Not drawn nearer than this, metres'),
        max: z
          .number()
          .min(0)
          .nullable()
          .optional()
          .describe('Not drawn farther than this, metres'),
      })
      // Naming no end would copy the distance it inherits into its own, changing nothing drawn.
      .refine(ends => ends.min !== undefined || ends.max !== undefined, {
        message: 'Name min or max (null takes that end away)',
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
      `The grid it loads on, which sets how far: a grid's name, or a preset distance made into a grid if none holds it yet (${OFFERED_PRESETS.map(preset => `${preset.name} ${preset.range} m`).join(', ')}); null takes its own away, so the setting for every object (or another rule naming it), else the first grid, decides — name the first grid to beat it`,
    ),
  drawDistance: DRAW_DISTANCE,
  farField: z.boolean().nullable().optional(),
}

/** The builders the engine's schema allows a layer, read from it. */
const hlodBuilders = async (): Promise<string[]> =>
  buildersOf(LAYER_ITEM.fieldsOf(await compilerFields()))

const builderRefusal = (builder: unknown, allowed: readonly string[]): string | null =>
  typeof builder === 'string' && allowed.includes(builder)
    ? null
    : `builder must be one of ${allowed.join(', ')}, got ${String(builder)}`

/** Refuses a builder the engine's schema does not list. */
export async function checkBuilder(builder: string): Promise<void> {
  const refusal = builderRefusal(builder, await hlodBuilders())
  if (refusal) throw new Error(refusal)
}

/** Refuses a setting the engine's schema gives no layer: the compiler would refuse the build. */
export async function checkLayerSettings(fields: readonly string[]): Promise<void> {
  const known = LAYER_ITEM.fieldsOf(await compilerFields())
  const unknown = fields.filter(field => !Object.hasOwn(known, field))
  if (unknown.length)
    throw new Error(`No HLOD layer setting ${unknown.join(', ')}: ${Object.keys(known).join(', ')}`)
}

export async function checkLayers(layers: readonly HlodLayer[]): Promise<void> {
  const allowed = await hlodBuilders()
  const seen = new Set<string>()
  for (const layer of layers) {
    const name = layerName(layer)
    if (!name.trim()) throw new Error('Every HLOD layer needs a name')
    if (seen.has(name)) throw new Error(`Two HLOD layers are named ${name}`)
    seen.add(name)
    const refusal = builderRefusal(layer.builder, allowed)
    if (refusal) throw new Error(`Layer ${name}: ${refusal}`)
  }
  for (const layer of layers)
    if (layer.parent !== undefined && layer.parent !== null && typeof layer.parent !== 'string')
      throw new Error(`Layer ${layerName(layer)}: parent must name another layer`)
}

const looping = (layers: readonly HlodLayer[]) =>
  layers.map(layerName).filter(name => loopsBack(layers, name))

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
  if (streamingOff(options)) throw new Error(`No grid to rename: ${STREAMING_OFF}`)
  // The default grid, unwritten, is one too: named, it is written down with its new name.
  const names = gridNamesOf(options)
  if (!hasGrid(names, from)) throw new Error(`No grid ${from} (${names.join(', ')})`)
  const next = renameGrid(options, from, to)
  checkGrids(gridsOf(next))
  return next
}

/**
 * Refuses a layer of its own a model does not hold, before an object is put in it: none is, in an
 * HLOD the compiler refuses, which is said first.
 */
export function checkModelLayer(options: Options, patch: ObjectPatch): void {
  if (typeof patch.hlodLayer !== 'string') return
  checkHlod(options.hlod)
  const layers = layersOf(options).map(layerName)
  if (!layers.includes(patch.hlodLayer))
    throw new Error(
      `${patch.hlodLayer} is none of this model's HLOD layers (${layers.join(', ') || 'none: compile.setHlodLayers makes them'})`,
    )
}

/** Refuses a grid `options` does not hold, before an element is put on it; `owner` holds them. */
export function checkGrid(options: Options, patch: ObjectPatch, owner: string): void {
  const grid = patch.runtimeGrid
  if (typeof grid !== 'string') return
  if (streamingOff(options))
    throw new Error(`No grid for this ${owner}'s elements to load on: ${STREAMING_OFF}`)
  // The default grid, unwritten, is one too: an element names it to leave a grid it inherits.
  const names = gridNamesOf(options)
  if (!hasGrid(names, grid))
    throw new Error(`${grid} is none of this ${owner}'s grids (${names.join(', ')})`)
}
