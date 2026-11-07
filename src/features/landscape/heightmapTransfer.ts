import { safeFileName } from '@/model/project'
import type { ReliefLayer } from '@/model/world'
import { patchTerrain, refuseLockedSculpt, terrainOf } from '@/model/worldEdits'
import type { HeightmapSamples } from '@/shared/domain/heightmap'
import {
  heightmapFormatOf,
  heightmapFromPng,
  heightmapFromRaw16,
  png16FromHeightmap,
  raw16FromHeightmap,
} from '@/shared/domain/heightmapFiles'
import { exrFromHeightmap, heightmapFromExr } from '@/shared/domain/openExr'
import { worldY } from '@/shared/domain/relief'
import { fastReliefReader } from '@/shared/domain/reliefFastRead'
import { editLevel, requireLevel } from '@/stores/level'
import { projectFs } from '@/stores/project'
import { basename, dirname, joinPath } from '@/vfs/types'
import {
  HEIGHTMAP_ELEVATION,
  type HeightmapExportContent,
  type HeightmapExportFormat,
  type HeightmapFit,
} from './heightmapOptions'
import { DEFAULT_COMPONENTS, FLAT_ELEVATION, MOST_SAMPLES } from './landscapeComponents'
import { createTerrain, refuseShear } from './terrainOps'
import { bilinear } from './terrainResize'
import { editorTerrainFiles, writeHeightmap } from './terrainProject'

/**
 * The Import / Export tool on the studio's terrain: a heightmap file of the project — OpenEXR,
 * PNG 8 or 16 bits, RAW 16 bits — laid under a terrain or a new one, its resolution fitted to whole
 * components (kept, resampled, padded or cropped), and the relief written back out in the same
 * three formats. An OpenEXR imported as it is stays the file the terrain points at, as in the
 * studio; anything else is converted once into an OpenEXR beside the terrain's own.
 */

type HeightmapImport = {
  /** A terrain to lay it under; absent, a new terrain named after the file. */
  terrainId?: string
  path: string
  fit?: HeightmapFit
  /** Metres between samples of a new terrain (1 m by default). */
  quad?: number
  /** World heights the file's 0 and 1 map to; a new terrain takes ±256 m. */
  elevation?: { min: number; max: number }
  /** The file's first row lands at the largest Z. */
  flipZ?: boolean
  /** A RAW file that is no square: its width in samples. */
  width?: number
}

async function readHeightmapFile(path: string, width?: number): Promise<HeightmapSamples> {
  const bytes = await projectFs().read(path)
  const format = heightmapFormatOf(bytes, path)
  if (format === 'exr') return heightmapFromExr(bytes)
  if (format === 'png') return heightmapFromPng(bytes)
  if (format === 'raw') return heightmapFromRaw16(bytes, width)
  throw new Error(`${path} is no heightmap: give an OpenEXR, a PNG or a RAW 16-bit file`)
}

/** The nearest whole number of `grain`-quad components to `samples`, by `fit`. */
function fittedSide(samples: number, grain: number, fit: HeightmapFit): number {
  const quads = samples - 1
  const most = Math.floor((MOST_SAMPLES - 1) / grain)
  const whole =
    fit === 'pad'
      ? Math.ceil(quads / grain)
      : fit === 'crop'
        ? Math.floor(quads / grain)
        : Math.round(quads / grain)
  return Math.min(Math.max(whole, 1), most) * grain + 1
}

/** `samples` fitted to whole components of `grain` quads; refused by `keep` when they are not. */
export function fitHeightmap(
  samples: HeightmapSamples,
  grain: number,
  fit: HeightmapFit,
): HeightmapSamples {
  const width = fittedSide(samples.width, grain, fit === 'keep' ? 'resample' : fit)
  const height = fittedSide(samples.height, grain, fit === 'keep' ? 'resample' : fit)
  if (width === samples.width && height === samples.height) return samples
  if (fit === 'keep')
    throw new Error(
      `A heightmap of ${samples.width} × ${samples.height} samples is no whole number of ${grain}-quad components: resample, pad or crop it to ${width} × ${height}`,
    )
  return fit === 'resample'
    ? {
        width,
        height,
        values: bilinear(samples.values, samples.width, samples.height, width, height),
      }
    : framed(samples, width, height)
}

/** Cropped where it is larger, its edge repeated where it is smaller. */
function framed(samples: HeightmapSamples, width: number, height: number): HeightmapSamples {
  const values = new Float32Array(width * height)
  for (let z = 0; z < height; z++) {
    const row = Math.min(z, samples.height - 1) * samples.width
    for (let x = 0; x < width; x++)
      values[z * width + x] = samples.values[row + Math.min(x, samples.width - 1)] ?? 0
  }
  return { width, height, values }
}

function flippedZ(samples: HeightmapSamples): HeightmapSamples {
  const { width, height } = samples
  const values = new Float32Array(width * height)
  for (let z = 0; z < height; z++)
    values.set(samples.values.subarray((height - 1 - z) * width, (height - z) * width), z * width)
  return { width, height, values }
}

/** Lays a heightmap file under a terrain, or under a new one; returns the terrain. */
export async function importHeightmapFile(input: HeightmapImport): Promise<ReliefLayer> {
  const level = requireLevel()
  const held = input.terrainId ? terrainOf(level, input.terrainId) : null
  const grain = held?.grain ?? DEFAULT_COMPONENTS.grain
  const read = await readHeightmapFile(input.path, input.width)
  const turned = input.flipZ ? flippedZ(read) : read
  const samples = fitHeightmap(turned, grain, input.fit ?? 'keep')
  const plain =
    turned === read && samples === read && /\.exr$/i.test(input.path) && !input.elevation
  if (!held) {
    const name = basename(input.path).replace(/\.[^.]+$/, '')
    return createTerrain({
      name: safeFileName(name) || undefined,
      samples,
      grain,
      ...(input.quad ? { quad: input.quad } : {}),
      elevation:
        input.elevation ?? (/\.exr$/i.test(input.path) ? FLAT_ELEVATION : HEIGHTMAP_ELEVATION),
    })
  }
  refuseLockedSculpt(held)
  const before = await editorTerrainFiles.loadHeightmap(held.heightmap.assetId).catch(() => null)
  const resized = before && (before.width !== samples.width || before.height !== samples.height)
  if (resized) refuseShear(held, 'A heightmap of another size')
  // An OpenEXR used as it is stays the file the terrain reads, as the studio points at its asset.
  if (plain) await editorTerrainFiles.loadHeightmap(input.path)
  const path = plain ? input.path : await writeHeightmap(dirname(held.heightmap.assetId), samples)
  const next = editLevel(`terrain:${held.id}:heightmap:${path}`, current =>
    patchTerrain(current, held.id, {
      heightmap: { assetId: path },
      ...(input.elevation ? { elevation: input.elevation } : {}),
    }),
  )
  return terrainOf(next, held.id)
}

const EXTENSION: Record<HeightmapExportFormat, string> = { exr: 'exr', png: 'png', raw: 'r16' }

/**
 * Writes a terrain's relief as a file of the project. A 16-bit file maps the terrain's elevation
 * to 0..65535; heights the edit layers pushed past it are clipped, unless `fitRange` stretches
 * the file over the heights the relief really reaches. One edit layer alone is what it adds to
 * the relief: in OpenEXR as it is, in 16 bits centred on half grey. Returns the path and the
 * world heights (or, for an edit layer, the offsets) the file's 0 and 1 stand for.
 */
export async function exportHeightmap(input: {
  terrainId: string
  format: HeightmapExportFormat
  content?: HeightmapExportContent
  editId?: string
  fitRange?: boolean
  path?: string
}) {
  const terrain = terrainOf(requireLevel(), input.terrainId)
  const base = await editorTerrainFiles.loadHeightmap(terrain.heightmap.assetId)
  const content = input.content ?? 'combined'
  if (content === 'edit') return exportEditLayer(terrain, base, { ...input, content })
  const read =
    content === 'base'
      ? (sx: number, sz: number) => base.values[sz * base.width + sx] ?? 0
      : fastReliefReader(base, terrain.grain, terrain.edits, terrain)
  const { values, low, high } = sampled(base, read)
  const sixteen = input.format !== 'exr'
  const stretch = sixteen && input.fitRange && high > low
  if (stretch)
    for (let at = 0; at < values.length; at++) values[at] = ((values[at] ?? 0) - low) / (high - low)
  const elevation = stretch
    ? { min: worldY(low, terrain.elevation), max: worldY(high, terrain.elevation) }
    : terrain.elevation
  return writeExport(terrain, base, input, { values, stretch, label: content, elevation })
}

/** Every sample `read` gives over the heightmap, laid row by row, and their range. */
function sampled(base: HeightmapSamples, read: (sx: number, sz: number) => number) {
  const values = new Float32Array(base.width * base.height)
  let low = Infinity
  let high = -Infinity
  for (let sz = 0; sz < base.height; sz++)
    for (let sx = 0; sx < base.width; sx++) {
      const value = read(sx, sz)
      values[sz * base.width + sx] = value
      if (value < low) low = value
      if (value > high) high = value
    }
  return { values, low, high }
}

/** The file of an export: beside the terrain's heightmap unless a path is given. */
async function writeExport(
  terrain: ReliefLayer,
  base: HeightmapSamples,
  input: { format: HeightmapExportFormat; path?: string },
  made: {
    values: Float32Array
    stretch: boolean | undefined
    label: string
    elevation: { min: number; max: number }
  },
) {
  const { values, stretch, label, elevation } = made
  const clipped =
    input.format !== 'exr' && !stretch ? values.filter(value => value < 0 || value > 1).length : 0
  const samples = { width: base.width, height: base.height, values }
  const bytes =
    input.format === 'exr'
      ? exrFromHeightmap(samples)
      : input.format === 'png'
        ? png16FromHeightmap(samples)
        : raw16FromHeightmap(samples)
  const path =
    input.path ??
    joinPath(
      dirname(terrain.heightmap.assetId),
      `${safeFileName(terrain.name)}-${label}.${EXTENSION[input.format]}`,
    )
  await projectFs().write(path, bytes)
  return { path, elevation, resolution: { x: base.width, z: base.height }, clipped }
}

/**
 * What one edit layer adds to the relief: the relief as drawn less the relief without it, so its
 * alpha and its mask are in. OpenEXR keeps the offsets as they are, in the heightmap's own unit
 * (1 is the terrain's whole elevation span); 16 bits put 0 at half grey and the span at each end.
 */
async function exportEditLayer(
  terrain: ReliefLayer,
  base: HeightmapSamples,
  input: {
    format: HeightmapExportFormat
    content: 'edit'
    editId?: string
    fitRange?: boolean
    path?: string
  },
) {
  if (!input.editId) throw new Error('Name the edit layer to export: editId')
  const edit = terrain.edits.find(one => one.id === input.editId)
  if (!edit) throw new Error(`Terrain ${terrain.name} has no edit layer ${input.editId}`)
  const all = fastReliefReader(base, terrain.grain, terrain.edits, terrain)
  const others = terrain.edits.filter(one => one.id !== edit.id)
  const without = fastReliefReader(base, terrain.grain, others, terrain)
  const sixteen = input.format !== 'exr'
  const { values, low, high } = sampled(base, (sx, sz) => all(sx, sz) - without(sx, sz))
  const stretch = sixteen && input.fitRange && high > low
  if (sixteen)
    for (let at = 0; at < values.length; at++) {
      const offset = values[at] ?? 0
      values[at] = stretch ? (offset - low) / (high - low) : 0.5 + offset / 2
    }
  const span = terrain.elevation.max - terrain.elevation.min
  const elevation = !sixteen
    ? { min: 0, max: span }
    : stretch
      ? { min: low * span, max: high * span }
      : { min: -span, max: span }
  const label = safeFileName(edit.name) || 'edit'
  return writeExport(terrain, base, input, { values, stretch, label, elevation })
}
