import type { PackedReliefChunk, ReliefMask, ReliefSculpt } from '@/model/world'
import type { HeightmapSamples } from '@/shared/domain/heightmap'
import {
  chunkCountAlong,
  packDeltas,
  texelStep,
  unpackDeltas,
  type ReliefExtent,
  type ReliefOverlay,
  type ReliefRead,
} from '@/shared/domain/relief'
import { clamp } from '@/shared/numeric'
import {
  chunkDeltaReader,
  combinedReader,
  fastOverlayOf,
  type FastOverlay,
} from '@/shared/domain/reliefFastRead'

/**
 * What a brush writes into: one edit layer's deltas (its sculpt, or its painted mask) held dense
 * over the whole terrain while strokes run, each chunk decoded the first time a dab reaches it
 * and packed again only when the stroke commits. The studio's `applyReliefSculpt` unpacked and
 * repacked every chunk a dab touched, base64 included, once per dab.
 *
 * The file keeps AI Desktop Studio's shape: a chunk holds its border samples, which its neighbour
 * holds too. A sample is read from the chunk that owns it (`floor(sample / grain)`, the last one
 * keeping the far edge), as the studio's reader does, and written into every chunk that holds it.
 */

type DeltaStore = {
  readonly width: number
  readonly height: number
  at(sx: number, sz: number): number
  add(sx: number, sz: number, value: number): void
  set(sx: number, sz: number, value: number): void
  /** The chunks written since the last call, packed. */
  take(): PackedReliefChunk[]
}

export function createDeltaStore(
  width: number,
  height: number,
  grain: number,
  packed: ReliefSculpt | undefined,
): DeltaStore {
  const columns = chunkCountAlong(width, grain)
  const rows = chunkCountAlong(height, grain)
  const dense = new Float32Array(width * height)
  const ready = new Uint8Array(columns * rows)
  // A flag per chunk and the order they were first written in: a Set's add, up to four a sample,
  // was most of a raise dab.
  const touched = new Uint8Array(columns * rows)
  const order: number[] = []
  const touch = (key: number) => {
    if (touched[key]) return
    touched[key] = 1
    order.push(key)
  }
  const payloads = new Map<number, string>()
  for (const chunk of packed?.chunks ?? []) {
    const key = chunk.row * columns + chunk.column
    if (!payloads.has(key)) payloads.set(key, chunk.payload)
  }
  const spanOf = (index: number, samples: number) =>
    clamp(samples - 1 - index * grain, 0, grain) + 1

  /** Copies the samples chunk `key` owns from its payload into the dense array. */
  const decode = (key: number) => {
    ready[key] = 1
    const payload = payloads.get(key)
    if (!payload) return
    const column = key % columns
    const row = (key - column) / columns
    const chunkWidth = spanOf(column, width)
    const chunkHeight = spanOf(row, height)
    const deltas = unpackDeltas(payload, chunkWidth * chunkHeight)
    // Owned: all but the far border, which the next chunk owns — unless there is none.
    const ownedWidth = column === columns - 1 ? chunkWidth : chunkWidth - 1
    const ownedHeight = row === rows - 1 ? chunkHeight : chunkHeight - 1
    for (let z = 0; z < ownedHeight; z++) {
      const from = z * chunkWidth
      dense.set(
        deltas.subarray(from, from + ownedWidth),
        (row * grain + z) * width + column * grain,
      )
    }
  }
  const ownerOf = (sx: number, sz: number) =>
    Math.min(Math.floor(sz / grain), rows - 1) * columns +
    Math.min(Math.floor(sx / grain), columns - 1)
  const readyAt = (sx: number, sz: number) => {
    const key = ownerOf(sx, sz)
    if (!ready[key]) decode(key)
  }
  /** Stores a sample and names every chunk that holds it, its neighbours' borders included. */
  const write = (sx: number, sz: number, value: number) => {
    dense[sz * width + sx] = value
    const column = Math.floor(sx / grain)
    const row = Math.floor(sz / grain)
    const onColumn = sx % grain === 0 && column > 0
    const onRow = sz % grain === 0 && row > 0
    if (column < columns && row < rows) touch(row * columns + column)
    if (onColumn && row < rows) touch(row * columns + column - 1)
    if (onRow && column < columns) touch((row - 1) * columns + column)
    if (onColumn && onRow) touch((row - 1) * columns + column - 1)
  }

  return {
    width,
    height,
    at(sx, sz) {
      readyAt(sx, sz)
      return dense[sz * width + sx] ?? 0
    },
    add(sx, sz, value) {
      readyAt(sx, sz)
      const at = sz * width + sx
      write(sx, sz, (dense[at] ?? 0) + value)
    },
    set(sx, sz, value) {
      readyAt(sx, sz)
      write(sx, sz, value)
    },
    take() {
      const chunks: PackedReliefChunk[] = []
      for (const key of order) {
        const column = key % columns
        const row = (key - column) / columns
        const chunkWidth = spanOf(column, width)
        const chunkHeight = spanOf(row, height)
        // Its far borders are its neighbours' to read: they must be in the dense array first.
        readyAt(column * grain + chunkWidth - 1, row * grain)
        readyAt(column * grain, row * grain + chunkHeight - 1)
        readyAt(column * grain + chunkWidth - 1, row * grain + chunkHeight - 1)
        readyAt(column * grain, row * grain)
        const deltas = new Float32Array(chunkWidth * chunkHeight)
        for (let z = 0; z < chunkHeight; z++) {
          const from = (row * grain + z) * width + column * grain
          deltas.set(dense.subarray(from, from + chunkWidth), z * chunkWidth)
        }
        const payload = packDeltas(deltas)
        payloads.set(key, payload)
        chunks.push({ column, row, payload })
      }
      for (const key of order) touched[key] = 0
      order.length = 0
      return chunks
    },
  }
}

/** The edit layer a brush works on, as the field sees it. */
type ArmedEdit = { alpha: number; mask?: ReliefMask; sculpt?: ReliefSculpt }

/**
 * Everything a dab needs on one terrain: the samples' geometry, the armed edit's deltas, and the
 * combined height (base, the other edit layers, the armed one) a smooth, a flatten or an erosion
 * reads. The other layers do not change while a stroke runs; the armed one is read live.
 */
export type SculptField = {
  samples: HeightmapSamples
  extent: ReliefExtent
  /** Quads per component side: what the component brush covers. */
  grain: number
  step: { x: number; z: number }
  deltas: DeltaStore
  read: ReliefRead
  /** The region mask every brush is multiplied by, when it is in use. */
  region?: ((sx: number, sz: number) => number) | null
}

export function createSculptField(input: {
  samples: HeightmapSamples
  extent: ReliefExtent
  grain: number
  others: readonly ReliefOverlay[]
  armed: ArmedEdit
}): SculptField {
  const { samples, extent, grain, armed } = input
  const deltas = createDeltaStore(samples.width, samples.height, grain, armed.sculpt)
  const others = input.others.flatMap(overlay => fastOverlayOf(samples, grain, overlay) ?? [])
  // The studio reads the armed edit as enabled, at its alpha, under its own mask.
  const own: FastOverlay | null =
    armed.alpha === 0
      ? null
      : {
          alpha: armed.alpha,
          delta: deltas.at,
          ...(armed.mask ? { mask: armed.mask } : {}),
          ...(armed.mask?.kind === 'painted'
            ? {
                painted: chunkDeltaReader(samples.width, samples.height, grain, armed.mask.weights),
              }
            : {}),
        }
  return {
    samples,
    extent,
    grain,
    step: texelStep(extent.size, samples),
    deltas,
    read: combinedReader(samples, own ? [...others, own] : others, extent),
  }
}

/** A painted mask's weights as a brush writes them: no height to read. */
export function createMaskField(input: {
  samples: HeightmapSamples
  extent: ReliefExtent
  grain: number
  weights: ReliefSculpt | undefined
}): SculptField {
  const { samples, extent, grain } = input
  const deltas = createDeltaStore(samples.width, samples.height, grain, input.weights)
  return {
    samples,
    extent,
    grain,
    step: texelStep(extent.size, samples),
    deltas,
    read: (sx, sz) => samples.values[sz * samples.width + sx] ?? 0,
  }
}
