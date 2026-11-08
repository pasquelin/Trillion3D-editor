import type { BufferAttribute, Mesh, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { ReliefLayer, TerrainEditLayer, WorldLayer } from '@/model/world'
import type { GroundPaint } from '@/shared/domain/groundPaint'
import type { HeightmapSamples } from '@/shared/domain/heightmap'
import {
  chunkCountAlong,
  chunkLayout,
  sameExtent,
  unpackDeltas,
  type ReliefChunkLayout,
  type ReliefExtent,
  type ReliefRead,
  type ReliefSculpt,
} from '@/shared/domain/relief'
import { payloadsOf } from '@/shared/domain/reliefPacking'
import { chunkDeltaReader, fastReliefReader } from '@/shared/domain/reliefFastRead'
import { rayHitSurface, type Point3, type ReliefSurfaceRead } from '@/shared/domain/reliefRay'
import { enabledTerrains } from '@/shared/domain/world'
import { clamp } from '@/shared/numeric'
import type { AssetSource } from './build'
import { blendChanged, dirtiedChunks } from './reliefSurfaceEdits'
import {
  changedRect,
  chunkLists,
  expandRect,
  grownTo,
  writeHeights,
  writeNormals,
  type SampleRect,
} from './terrainGeometry'
import type { TerrainFiles } from './terrainFiles'
import { createTerrainMaterial, groundSignature, type TerrainMaterial } from './terrainMaterial'

/**
 * The terrains a level draws: one dynamic engine mesh per chunk, so a stroke rewrites the vertices
 * of the chunks it dirtied in place and the engine uploads them without cutting its pages again.
 * Ported from AI Desktop Studio's `reliefSurface.ts`; what differs is the engine underneath and
 * the build, done here on the main thread where the studio uses a worker (`ecarts-moteur.md`).
 */

export type TerrainHit = Point3 & { terrainId: string; distance: number }

export type TerrainSurfaceHost = {
  engine: Engine
  assets: AssetSource
  files: TerrainFiles
  /** The editor's view: the painted-mask tint is drawn. */
  editor: boolean
  /** The editor theme's accent, which a painted mask is tinted in. */
  accent?: string
  /** Something new to draw: a load landed, a stroke moved vertices. */
  onChange(): void
  warn(text: string): void
  /** The view's frames: a stroke's uploads are spaced by them; a game never edits, so has none. */
  onFrame?(listener: () => void): () => void
  /** The editor's region mask on a terrain of this many samples, 0 to 1 a sample, tinted apart. */
  region?(
    terrainId: string,
    width: number,
    height: number,
  ): ((sx: number, sz: number) => number) | null
}

/** A chunk's mesh and the very arrays its attributes hold, written in place. */
type Chunk = {
  mesh: Mesh
  layout: ReliefChunkLayout
  position: BufferAttribute
  positions: Float32Array
  normal: BufferAttribute
  normals: Float32Array
  color: BufferAttribute | null
  colors: Float32Array | null
  /** Written lists waiting for their upload, and the frame of the last one. */
  dirty: Set<BufferAttribute>
  uploaded: number
  tinted: boolean
  /** Its lowest and highest vertex: the terrain's box is theirs, read without a vertex walk. */
  low: number
  high: number
}

type Held = {
  samples: HeightmapSamples
  extent: ReliefExtent
  grain: number
  edits: readonly TerrainEditLayer[]
  read: ReliefRead
}

type TerrainView = {
  group: Object3D
  chunks: Map<string, Chunk>
  held: Held | null
  /** The layer `held` was built from: the same one again is nothing to do. */
  applied: ReliefLayer | null
  loading: string | null
  wanted: ReliefLayer | null
  look: TerrainMaterial | null
  /** A look read again for a picture changed, put on in `look`'s place once its pictures are in. */
  pending: TerrainMaterial | null
  signature: string | null
}

/** Frames between two uploads of one chunk: two apart at the least, one more for a late read. */
const UPLOAD_GAP = 3

/** The painted-mask tint: the host's accent, mixed this far over white where a mask is full. */
const TINT_RATIO = 0.55

/** The region mask's tint, warm so a region reads apart from an edit layer's painted mask. */
const REGION_TINT = { color: '#e8a33d', ratio: 0.5 }

export function createTerrainSurface(root: Object3D, host: TerrainSurfaceHost) {
  const { engine } = host
  const group = engine.object.group()
  group.name = 'Terrain'
  root.add(group)
  const views = new Map<string, TerrainView>()
  const tint = engine.math.color(host.accent ?? '#ffffff')
  const regionTint = engine.math.color(REGION_TINT.color)

  // A geometry written on two frames in a row turns dynamic by itself, and a dynamic geometry that
  // joins a running world is not drawn (ecarts-moteur.md): the chunk vanished mid-stroke. Its
  // lists are written at once, the upload of each chunk waits `UPLOAD_GAP` frames after its last.
  const waiting = new Set<Chunk>()
  let frame = 0
  const flush = () => {
    for (const chunk of waiting) {
      if (host.onFrame && frame - chunk.uploaded < UPLOAD_GAP) continue
      for (const attribute of chunk.dirty) attribute.needsUpdate = true
      chunk.dirty.clear()
      chunk.uploaded = frame
      waiting.delete(chunk)
    }
    host.onChange()
  }
  const forget = (chunk: Chunk) => {
    waiting.delete(chunk)
    chunk.mesh.destroy()
  }
  const upload = (chunk: Chunk, attribute: BufferAttribute) => {
    chunk.dirty.add(attribute)
    waiting.add(chunk)
  }
  const stopFrames = host.onFrame?.(() => {
    frame++
    if (waiting.size) flush()
  })

  const drop = (id: string, view: TerrainView) => {
    for (const chunk of view.chunks.values()) forget(chunk)
    view.chunks.clear()
    view.look?.dispose()
    view.pending?.dispose()
    view.group.destroy()
    views.delete(id)
  }

  const viewOf = (layer: ReliefLayer): TerrainView => {
    const held = views.get(layer.id)
    if (held) return held
    const made: TerrainView = {
      group: engine.object.group(),
      chunks: new Map(),
      held: null,
      applied: null,
      loading: null,
      wanted: null,
      look: null,
      pending: null,
      signature: null,
    }
    made.group.name = `relief-${layer.id}`
    group.add(made.group)
    views.set(layer.id, made)
    return made
  }

  const sync = (layers: readonly WorldLayer[]) => {
    const wanted = enabledTerrains(layers)
    const ids = new Set(wanted.map(layer => layer.id))
    for (const [id, view] of [...views]) if (!ids.has(id)) drop(id, view)
    for (const layer of wanted) {
      const view = viewOf(layer)
      view.wanted = layer
      const path = layer.heightmap.assetId
      const samples = host.files.heightmap(path)
      if (samples) {
        apply(view, layer, samples)
        continue
      }
      if (view.loading === path) continue
      view.loading = path
      void host.files
        .loadHeightmap(path)
        .then(() => {
          const latest = views.get(layer.id)?.wanted
          if (!latest || latest.heightmap.assetId !== path) return
          const loaded = host.files.heightmap(path)
          if (loaded) apply(view, latest, loaded)
          host.onChange()
        })
        .catch(error =>
          host.warn(`terrain ${layer.name}: ${path} could not be read (${String(error)})`),
        )
        .finally(() => {
          if (view.loading === path) view.loading = null
        })
    }
  }

  const apply = (view: TerrainView, layer: ReliefLayer, samples: HeightmapSamples) => {
    // Another layer of the list changed: this terrain keeps its reader and its decoded chunks.
    if (view.applied === layer && view.held?.samples === samples) return
    view.applied = layer
    const signature = groundSignature(layer)
    if (signature !== view.signature || !view.look) {
      view.look?.dispose()
      view.pending?.dispose()
      view.pending = null
      view.signature = signature
      view.look = createTerrainMaterial(
        {
          engine,
          assets: host.assets,
          files: host.files,
          tint: host.editor,
          onReady: host.onChange,
          warn: host.warn,
        },
        layer,
      )
      for (const chunk of view.chunks.values()) chunk.mesh.material = view.look.material
    }
    const extent: ReliefExtent = layer
    const before = view.held
    const rebuild = needsRebuild(before, samples, layer.grain, extent, layer.edits)
    // The same relief under another name or look reads as before, from the chunks decoded already.
    const read =
      before && !rebuild && before.edits === layer.edits
        ? before.read
        : fastReliefReader(samples, layer.grain, layer.edits, extent)
    if (rebuild) {
      build(view, samples, extent, layer, read)
    } else if (before) {
      patch(view, before, samples, extent, layer, read)
    }
    view.held = { samples, extent, grain: layer.grain, edits: layer.edits, read }
  }

  const build = (
    view: TerrainView,
    samples: HeightmapSamples,
    extent: ReliefExtent,
    layer: ReliefLayer,
    read: ReliefRead,
  ) => {
    for (const chunk of view.chunks.values()) forget(chunk)
    view.chunks.clear()
    const columns = chunkCountAlong(samples.width, layer.grain)
    const rows = chunkCountAlong(samples.height, layer.grain)
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const layout = chunkLayout(column, row, samples.width, samples.height, layer.grain)
        const chunk = chunkOf(view, samples, extent, layout, layer, read)
        view.chunks.set(keyOf(column, row), chunk)
      }
    }
  }

  const chunkOf = (
    view: TerrainView,
    samples: HeightmapSamples,
    extent: ReliefExtent,
    layout: ReliefChunkLayout,
    layer: ReliefLayer,
    read: ReliefRead,
  ): Chunk => {
    const lists = chunkLists(samples, extent, layout, read)
    const position = new engine.BufferAttribute(lists.position, 3)
    const normal = new engine.BufferAttribute(lists.normal, 3)
    const colors = host.editor ? new Float32Array(lists.position.length).fill(1) : null
    const color = colors ? new engine.BufferAttribute(colors, 3) : null
    const geometry = engine.geometry.createBuffer({
      position,
      normal,
      uv: new engine.BufferAttribute(lists.uv, 2),
      index: new engine.BufferAttribute(lists.index, 1),
      ...(color ? { color } : {}),
    })
    // Not declared dynamic: a dynamic geometry that joins a running world draws nothing (measured
    // on the pinned engine, see ecarts-moteur.md). A chunk rewritten on consecutive frames — a
    // stroke — turns dynamic by itself (`geometry-dynamic`); a single edit cuts it again.
    const material = view.look?.material ?? engine.material.meshStandard()
    const mesh = engine.object.mesh(geometry, material)
    mesh.name = `relief-chunk-${layout.column}-${layout.row}`
    mesh.castShadow = true
    const chunk: Chunk = {
      mesh,
      layout,
      position,
      positions: lists.position,
      normal,
      normals: lists.normal,
      color,
      colors,
      dirty: new Set(),
      uploaded: -Infinity,
      tinted: false,
      low: 0,
      high: 0,
    }
    measure(chunk)
    if (color) writeTint(chunk, samples, layer)
    // Written before it was ever drawn: its first read takes the tint, no upload is owed.
    chunk.dirty.clear()
    waiting.delete(chunk)
    view.group.add(mesh)
    return chunk
  }

  const patch = (
    view: TerrainView,
    before: Held,
    samples: HeightmapSamples,
    extent: ReliefExtent,
    layer: ReliefLayer,
    after: ReliefRead,
  ) => {
    const dirty = new Map<string, { layout: ReliefChunkLayout; rect: SampleRect }>()
    const moved = movedSamples(before.edits, layer.edits, samples, layer.grain)
    for (const { column, row } of dirtiedChunks(before.edits, layer.edits)) {
      const chunk = view.chunks.get(keyOf(column, row))
      if (!chunk) continue
      if (chunk.color) writeTint(chunk, samples, layer)
      // A slope mask reads its neighbours: a moved delta moves the height one sample around it.
      const hint = moved.get(keyOf(column, row))
      const within = hint ? expandRect(hint, chunk.layout, 1) : null
      const rect = within ? changedRect(chunk.layout, before.read, after, within) : null
      if (!rect) continue
      dirty.set(keyOf(column, row), { layout: chunk.layout, rect })
      writeHeights(chunk.positions, extent, chunk.layout, after, rect)
      measure(chunk)
      const around = expandRect(rect, chunk.layout, 1)
      writeNormals(chunk.normals, chunk.positions, samples, extent, chunk.layout, after, around)
      upload(chunk, chunk.position)
      upload(chunk, chunk.normal)
    }
    // A normal reads the ring around its vertex, and that ring crosses the chunk border: the
    // neighbour's edge is lit by heights this stroke moved, so its edge's normals are written again.
    for (const [key, strip] of borderingStrips(dirty, view.chunks)) {
      const chunk = view.chunks.get(key)
      if (!chunk) continue
      writeNormals(chunk.normals, chunk.positions, samples, extent, chunk.layout, after, strip)
      upload(chunk, chunk.normal)
    }
    if (waiting.size > 0) flush()
  }

  const writeTint = (chunk: Chunk, samples: HeightmapSamples, layer: ReliefLayer) => {
    const { color, colors: into } = chunk
    if (!color || !into) return
    const readers = layer.edits.flatMap(edit =>
      edit.enabled && edit.mask?.kind === 'painted'
        ? [chunkDeltaReader(samples.width, samples.height, layer.grain, edit.mask.weights)]
        : [],
    )
    const region = host.region?.(layer.id, samples.width, samples.height) ?? null
    // Nothing to tint and nothing tinted: a raise dab must not rewrite a chunk of white.
    if (readers.length === 0 && !region && !chunk.tinted) return
    chunk.tinted = readers.length > 0 || region !== null
    const { layout } = chunk
    for (let z = 0; z < layout.height; z++) {
      for (let x = 0; x < layout.width; x++) {
        const sx = layout.sampleX + x
        const sz = layout.sampleZ + z
        let peak = 0
        for (const read of readers) peak = Math.max(peak, clamp(read(sx, sz), 0, 1))
        const weight = peak * TINT_RATIO
        const warm = region ? clamp(region(sx, sz), 0, 1) * REGION_TINT.ratio : 0
        const at = (z * layout.width + x) * 3
        const r = 1 - weight + weight * tint.r
        const g = 1 - weight + weight * tint.g
        const b = 1 - weight + weight * tint.b
        into[at] = r + (regionTint.r - r) * warm
        into[at + 1] = g + (regionTint.g - g) * warm
        into[at + 2] = b + (regionTint.b - b) * warm
      }
    }
    upload(chunk, color)
  }

  return {
    sync,
    /** Every enabled terrain built: what the play mode waits for before it makes their bodies. */
    async ready(layers: readonly WorldLayer[]): Promise<void> {
      const paths = enabledTerrains(layers).map(layer => layer.heightmap.assetId)
      await Promise.allSettled(paths.map(path => host.files.loadHeightmap(path)))
      sync(layers)
    },
    /** The nearest terrain the ray meets, from the samples (`reliefRay.ts`). */
    rayHit(origin: Point3, direction: Point3, reach = 10_000): TerrainHit | null {
      let best: TerrainHit | null = null
      for (const [terrainId, view] of views) {
        const surface = surfaceOf(view)
        if (!surface) continue
        const hit = rayHitSurface(surface, origin, direction, best?.distance ?? reach)
        if (hit && (!best || hit.distance < best.distance)) best = { ...hit, terrainId }
      }
      return best
    },
    /** The combined surface of one terrain as drawn now, for brushes and placement. */
    surface(terrainId: string): ReliefSurfaceRead | null {
      const view = views.get(terrainId)
      return view ? surfaceOf(view) : null
    },
    /** Tints a terrain again from its masks and the region, once the region moved. */
    retint(terrainId: string): void {
      const view = views.get(terrainId)
      const layer = view?.wanted
      const samples = view?.held?.samples
      if (!view || !layer || !samples) return
      for (const chunk of view.chunks.values()) writeTint(chunk, samples, layer)
      if (waiting.size > 0) flush()
    },
    /**
     * A picture changed: each terrain whose ground reads it reads it again into a look of its own,
     * put on once its pictures are in — the ground never shows plain between two strokes.
     */
    pictureChanged(path: string): void {
      for (const view of views.values()) {
        const { applied } = view
        // Its albedos are what it reads by URL; the weights come from the decoded cache.
        const reads = applied?.groundMaterials.some(ground => ground.albedo.assetId === path)
        if (!applied || !view.look || !reads) continue
        view.pending?.dispose()
        const next: TerrainMaterial = createTerrainMaterial(
          {
            engine,
            assets: host.assets,
            files: host.files,
            tint: host.editor,
            warn: host.warn,
            onReady: () => {
              if (view.pending !== next) return
              view.pending = null
              view.look?.dispose()
              view.look = next
              for (const chunk of view.chunks.values()) chunk.mesh.material = next.material
              host.onChange()
            },
          },
          applied,
        )
        view.pending = next
      }
    },
    /** Live ground weights, written by the paint brush before the stroke is saved. */
    paintGround(terrainId: string, paint: GroundPaint): boolean {
      const done = views.get(terrainId)?.look?.paint(paint) ?? false
      if (done) host.onChange()
      return done
    },
    /** Every chunk mesh, for the play mode's static bodies. */
    meshes(): Mesh[] {
      return [...views.values()].flatMap(view => [...view.chunks.values()].map(chunk => chunk.mesh))
    },
    dispose() {
      stopFrames?.()
      for (const [id, view] of [...views]) drop(id, view)
      group.destroy()
    },
  }
}

function surfaceOf(view: TerrainView): ReliefSurfaceRead | null {
  const held = view.held
  if (!held) return null
  return {
    samples: held.samples,
    extent: held.extent,
    read: held.read,
    range: rangeOf(view.chunks),
  }
}

function needsRebuild(
  held: Held | null,
  samples: HeightmapSamples,
  grain: number,
  extent: ReliefExtent,
  edits: readonly TerrainEditLayer[],
): boolean {
  if (!held || held.samples !== samples || held.grain !== grain) return true
  return blendChanged(held.edits, edits) || !sameExtent(held.extent, extent)
}

/**
 * The heights the chunks reach, from each one's own bounds: a ray and the brush's rings ask on
 * every pointer move, and walking 4 million vertices of a 2049² terrain cost 4 ms each time.
 */
function rangeOf(chunks: ReadonlyMap<string, Chunk>): { min: number; max: number } {
  let min = Infinity
  let max = -Infinity
  for (const chunk of chunks.values()) {
    if (chunk.low < min) min = chunk.low
    if (chunk.high > max) max = chunk.high
  }
  return Number.isFinite(min) ? { min, max } : { min: 0, max: 0 }
}

/** Measures a chunk's lowest and highest vertex, once its heights are written. */
function measure(chunk: Chunk): void {
  let low = Infinity
  let high = -Infinity
  const array = chunk.positions
  for (let at = 1; at < array.length; at += 3) {
    const y = array[at] ?? 0
    if (y < low) low = y
    if (y > high) high = y
  }
  chunk.low = low
  chunk.high = high
}

/**
 * The vertices of the chunks touching a dirtied one whose normals read a height it moved: the
 * row or column on their shared border, along the moved rows or columns. A dirtied neighbour too:
 * its own rect covers the samples it moved, not one its border reads across. A sample on the
 * border itself dirties both chunks, so only the one past it is read across. A whole neighbour
 * cost 1.15 ms, its edge 43 µs.
 */
function borderingStrips(
  dirty: ReadonlyMap<string, { layout: ReliefChunkLayout; rect: SampleRect }>,
  chunks: ReadonlyMap<string, Chunk>,
): Map<string, SampleRect> {
  const strips = new Map<string, SampleRect>()
  const add = (column: number, row: number, strip: (layout: ReliefChunkLayout) => SampleRect) => {
    const key = keyOf(column, row)
    const near = chunks.get(key)
    if (!near) return
    const rect = strip(near.layout)
    const held = strips.get(key)
    strips.set(key, held ? unionOf(held, rect) : rect)
  }
  for (const { layout, rect } of dirty.values()) {
    const { column, row } = layout
    const rows = { minZ: rect.minZ, maxZ: rect.maxZ }
    const columns = { minX: rect.minX, maxX: rect.maxX }
    if (rect.minX <= 1)
      add(column - 1, row, near => ({ minX: near.width - 1, maxX: near.width - 1, ...rows }))
    if (rect.maxX >= layout.width - 2) add(column + 1, row, () => ({ minX: 0, maxX: 0, ...rows }))
    if (rect.minZ <= 1)
      add(column, row - 1, near => ({ minZ: near.height - 1, maxZ: near.height - 1, ...columns }))
    if (rect.maxZ >= layout.height - 2)
      add(column, row + 1, () => ({ minZ: 0, maxZ: 0, ...columns }))
  }
  return strips
}

function unionOf(one: SampleRect, other: SampleRect): SampleRect {
  return {
    minX: Math.min(one.minX, other.minX),
    maxX: Math.max(one.maxX, other.maxX),
    minZ: Math.min(one.minZ, other.minZ),
    maxZ: Math.max(one.maxZ, other.maxZ),
  }
}

/**
 * Per chunk, chunk-local, the samples whose deltas moved between two edit lists, sculpt or painted
 * mask: the combined height can move nowhere else (a slope mask aside, one sample around), so a
 * patch compares only there rather than every sample of each dirtied chunk twice.
 */
function movedSamples(
  before: readonly TerrainEditLayer[],
  after: readonly TerrainEditLayer[],
  samples: HeightmapSamples,
  grain: number,
): Map<string, SampleRect> {
  const moved = new Map<string, SampleRect>()
  const previous = new Map(before.map(edit => [edit.id, edit]))
  const next = new Map(after.map(edit => [edit.id, edit]))
  const compare = (left: ReliefSculpt | undefined, right: ReliefSculpt | undefined) => {
    const held = payloadsOf(left)
    const wanted = payloadsOf(right)
    for (const [key, chunk] of new Map([...held, ...wanted])) {
      const from = held.get(key)?.payload ?? ''
      const to = wanted.get(key)?.payload ?? ''
      if (from === to) continue
      const width = clamp(samples.width - 1 - chunk.column * grain, 0, grain) + 1
      const height = clamp(samples.height - 1 - chunk.row * grain, 0, grain) + 1
      const rect = differingRect(
        unpackDeltas(from, width * height),
        unpackDeltas(to, width * height),
        width,
      )
      if (!rect) continue
      const own = moved.get(key)
      moved.set(key, own ? unionOf(own, rect) : rect)
    }
  }
  for (const id of new Set([...previous.keys(), ...next.keys()])) {
    compare(previous.get(id)?.sculpt, next.get(id)?.sculpt)
    compare(paintedWeightsOf(previous.get(id)?.mask), paintedWeightsOf(next.get(id)?.mask))
  }
  return moved
}

/** Where two arrays laid row by row `width` wide disagree, or null. */
function differingRect(one: Float32Array, other: Float32Array, width: number): SampleRect | null {
  let rect: SampleRect | null = null
  for (let at = 0; at < one.length; at++) {
    if (one[at] === other[at]) continue
    const x = at % width
    rect = grownTo(rect, x, (at - x) / width)
  }
  return rect
}

function paintedWeightsOf(mask: TerrainEditLayer['mask']): ReliefSculpt | undefined {
  return mask?.kind === 'painted' ? mask.weights : undefined
}

function keyOf(column: number, row: number): string {
  return `${column}:${row}`
}
