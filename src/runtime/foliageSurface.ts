import type { Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { FoliageInstances, Interval, LevelFoliage } from '@/model/foliage'
import type { PackedReliefChunk } from '@/model/world'
import {
  FOLIAGE_CELL,
  FOLIAGE_STRIDE,
  F,
  cellCount,
  cellFloats,
  cellKey,
} from '@/model/foliageInstances'
import { noteModelBox } from '@/model/foliageBounds'
import { isLoadedModel } from './actors'
import type { AssetSource } from './build'
import { modelLoaded } from './modelLoadHook'
import { underWay } from './worldWork'

/**
 * The level's foliage as engine objects: each instance a placement of its type's compiled model
 * (`scene.load` of a manifest the world already read draws from the same pages — the engine's own
 * instancing; its instance buffer, `object.instances`, is not used here yet). The instances
 * are grouped in 32 m cells: a stroke rebuilds the cells it changed and no other, a cell past the
 * type's End Cull Distance is not drawn, and between Start and End a cell shows a shrinking share
 * of its instances, thinned as the distance grows. Placements cost the engine a JS object
 * each, so the cells nearest the eye are built first, up to a budget, and the far ones let go.
 */

/**
 * Placements kept at once, every type together. Measured on a four-mesh model: 20 000 draw at
 * 60 images a second but hold 2.4 GB of script memory; 5 000 hold 0.6 GB.
 */
export const FOLIAGE_LIVE_BUDGET = 5_000

/** How far the eye moves before the cells are weighed again, in metres. */
const EYE_STEP = 4

/**
 * Cells built at once: `scene.load` is cheap for a manifest already read, but thousands asked in
 * one go held the page for seconds; a few cells a frame, nearest first, keep it answering.
 */
const CELLS_AT_ONCE = 2

type FoliageHost = {
  engine: Engine
  /** The world that waits for the cells near the eye to be built (`worldSettled`). */
  world?: World
  scene: { load(url: string): Promise<Object3D> }
  assets: AssetSource
  /** Where the eye is now, or null before the first frame. */
  eye(): { x: number; y: number; z: number } | null
  /** Something new to draw. */
  onChange(): void
  warn(text: string): void
  /**
   * The world's density now (`world.foliage`), as its Foliage quality group and settings resolve
   * it: the share of the sets with `densityScaling` drawn, each by its field; absent, all.
   */
  density?(): FoliageDensity
}

/** The shares of the world's foliage family the surface reads: the scalable foliage and the grass
 *  drawn (its shadow settings are the engine's own, never read here). */
export type FoliageDensity = Pick<World['foliage'], 'foliageDensityScale' | 'grassDensityScale'>

/** Every copy drawn: no world's density, or the Foliage mode painting them. */
export const ALL_DRAWN: FoliageDensity = Object.freeze({
  foliageDensityScale: 1,
  grassDensityScale: 1,
})

type Cell = {
  column: number
  row: number
  chunk: PackedReliefChunk
  count: number
  group: Object3D
  models: Object3D[]
  /** The chunk the models were last posed from; another one means they are stale. */
  built: PackedReliefChunk | null
  serial: number
  /** How many of its instances the distance lets show (`shareAt`). */
  drawn: number
}

/**
 * What the surface draws: one model's instances and how far they show. A foliage type is one; a
 * scatter layer of AI Desktop Studio is one per model it draws (`scatterSurface.ts`).
 */
export type DrawnSet = {
  id: string
  name: string
  mesh: string
  enabled: boolean
  cullDistance: Interval
  instances: FoliageInstances
  /** Thinned with the world's density of its kind: the type's Enable Density Scaling. */
  densityScaling?: keyof FoliageDensity
  /** Whether its copies cast shadows: `false` takes every one off its model's nodes; left out, or
   *  `true`, each casts as its model says. */
  castShadow?: boolean
}

/** Whether a set's copies cast as their model says (`DrawnSet.castShadow`). */
const casts = (set: DrawnSet) => set.castShadow !== false

type Held = { type: DrawnSet; url: Promise<string>; cells: Map<string, Cell>; group: Object3D }

export function createFoliageSurface(root: Object3D, host: FoliageHost) {
  const group = host.engine.object.group()
  group.name = 'Foliage'
  root.add(group)
  const held = new Map<string, Held>()
  /** Placements let go are destroyed: the world gives their rows and memory back. */
  const release = (models: readonly Object3D[]) => {
    if (!models.length) return
    for (const model of models) model.destroy()
    // The frame without them must be drawn.
    host.onChange()
  }
  /** A group and the cells it holds go, their placements with them (`destroy` frees all below). */
  const dropGroup = (cells: Iterable<Cell>, groupOf: Object3D) => {
    for (const cell of cells) {
      // A build still loading for the cell destroys what it loads (`build`).
      cell.serial = ++serial
      cell.models.length = 0
    }
    groupOf.destroy()
    host.onChange()
  }
  let lastEye: { x: number; z: number } | null = null
  /** The density the cells were last weighed at: a new one weighs them again. */
  let lastDensity = ALL_DRAWN
  let clipped = false
  let serial = 0
  /** Cells waiting for their placements, nearest first, and how many build now. */
  let pending: { entry: Held; cell: Cell }[] = []
  let building = 0

  const syncType = (type: DrawnSet) => {
    let entry = held.get(type.id)
    // Another model, or shadows given back to the model's own word: its copies made again.
    if (entry && (entry.type.mesh !== type.mesh || casts(entry.type) !== casts(type))) {
      dropGroup(entry.cells.values(), entry.group)
      held.delete(type.id)
      entry = undefined
    }
    if (!entry) {
      const typeGroup = host.engine.object.group()
      typeGroup.name = `foliage-${type.id}`
      group.add(typeGroup)
      entry = { type, url: host.assets.url(type.mesh), cells: new Map(), group: typeGroup }
      held.set(type.id, entry)
    }
    entry.type = type
    const wanted = new Set<string>()
    for (const chunk of type.instances.chunks) {
      const key = cellKey(chunk.column, chunk.row)
      wanted.add(key)
      const cell = entry.cells.get(key)
      if (cell) {
        cell.chunk = chunk
        cell.count = cellCount(chunk)
        continue
      }
      const cellGroup = host.engine.object.group()
      cellGroup.visible = false
      entry.group.add(cellGroup)
      entry.cells.set(key, {
        column: chunk.column,
        row: chunk.row,
        chunk,
        count: cellCount(chunk),
        group: cellGroup,
        models: [],
        built: null,
        serial: 0,
        drawn: 0,
      })
    }
    for (const [key, cell] of entry.cells) {
      if (wanted.has(key)) continue
      dropGroup([cell], cell.group)
      entry.cells.delete(key)
    }
  }

  /** Poses the cell's models from its chunk, loading the placements it lacks. */
  const build = async (entry: Held, cell: Cell) => {
    const chunk = cell.chunk
    cell.built = chunk
    const mine = ++serial
    cell.serial = mine
    const floats = cellFloats(chunk)
    const count = cellCount(chunk)
    // Only what the distance and the budget let show: a thinned cell builds its share, no more.
    const wanted = Math.min(count, cell.drawn)
    const missing = Math.max(0, wanted - cell.models.length)
    if (missing) {
      try {
        const url = await entry.url
        const made = await Promise.all(Array.from({ length: missing }, () => host.scene.load(url)))
        if (cell.serial !== mine) {
          release(made)
          return
        }
        for (const model of made) cell.group.add(model)
        if (!casts(entry.type))
          for (const model of made)
            model.traverse(node => {
              node.castShadow = false
            })
        cell.models.push(...made)
        const [first] = made
        if (first && isLoadedModel(first)) {
          // One copy a cell is enough for its record to show a picture painted live.
          modelLoaded(entry.type.mesh, first, host.scene)
          const { min, max } = first.bounds
          noteModelBox(entry.type.mesh, {
            min: { x: min.x, y: min.y, z: min.z },
            max: { x: max.x, y: max.y, z: max.z },
          })
        }
      } catch (error) {
        host.warn(
          `foliage ${entry.type.name}: ${entry.type.mesh} could not be placed (${String(error)})`,
        )
        return
      }
    }
    release(cell.models.splice(count))
    cell.models.forEach((model, index) => {
      const at = spreadIndex(index, count) * FOLIAGE_STRIDE
      model.position.set(floats[at] ?? 0, floats[at + F.y] ?? 0, floats[at + F.z] ?? 0)
      model.rotation.set(floats[at + F.rx] ?? 0, floats[at + F.ry] ?? 0, floats[at + F.rz] ?? 0)
      model.scale.set(floats[at + F.sx] ?? 1, floats[at + F.sy] ?? 1, floats[at + F.sz] ?? 1)
      const visible = index < cell.drawn
      if (model.visible !== visible) model.visible = visible
    })
    host.onChange()
  }

  /** Whether a cell's models are posed from another chunk, or fewer than it shows. */
  const stale = (cell: Cell) => cell.built !== cell.chunk || cell.models.length < cell.drawn

  /** Starts the nearest waiting cells, a few at a time; each one done starts the next. */
  const pump = () => {
    while (building < CELLS_AT_ONCE && pending.length) {
      const next = pending.shift()
      if (!next || !stale(next.cell) || !held.has(next.entry.type.id)) continue
      building += 1
      const built = build(next.entry, next.cell).finally(() => {
        building -= 1
        pump()
      })
      underWay(host.world, built)
    }
  }

  let painted: readonly DrawnSet[] = []
  /** What the other sources draw: ADS's scatter layers, the grass of the paint layers. */
  const others = new Map<string, readonly DrawnSet[]>()

  const redraw = () => {
    const types = [...painted, ...[...others.values()].flat()]
    const ids = new Set(types.map(type => type.id))
    for (const [id, entry] of held) {
      if (ids.has(id)) continue
      dropGroup(entry.cells.values(), entry.group)
      held.delete(id)
    }
    for (const type of types) syncType(type)
    weigh(true)
    pump()
  }

  /**
   * Which cells are drawn and how many of their instances: the cull distances of each type, then
   * the budget, nearest first. Cheap when the eye stood still and nothing changed.
   */
  const weigh = (force: boolean) => {
    const eye = host.eye()
    if (!eye) return
    const density = host.density?.() ?? ALL_DRAWN
    const foliageDensityScale = density.foliageDensityScale
    // Thinned to it, never thickened: over 1, the grass grows denser instead (`grassField`).
    const grassDensityScale = Math.min(density.grassDensityScale, 1)
    const rescaled =
      foliageDensityScale !== lastDensity.foliageDensityScale ||
      grassDensityScale !== lastDensity.grassDensityScale
    if (
      !force &&
      !rescaled &&
      lastEye &&
      Math.hypot(eye.x - lastEye.x, eye.z - lastEye.z) < EYE_STEP
    )
      return
    lastEye = { x: eye.x, z: eye.z }
    lastDensity = { foliageDensityScale, grassDensityScale }
    const candidates: { entry: Held; cell: Cell; distance: number; share: number }[] = []
    for (const entry of held.values())
      for (const cell of entry.cells.values()) {
        const distance = cellDistance(cell, eye)
        candidates.push({
          entry,
          cell,
          distance,
          share: drawnShare(entry.type, distance, lastDensity),
        })
      }
    candidates.sort((a, b) => a.distance - b.distance)
    let live = 0
    let refused = 0
    let changed = false
    pending = []
    for (const { entry, cell, share } of candidates) {
      const wanted = Math.ceil(cell.count * share)
      // The last cell the budget reaches is thinned to what is left of it, not dropped whole.
      const drawn = Math.min(wanted, FOLIAGE_LIVE_BUDGET - live)
      const fits = drawn > 0
      refused += wanted - Math.max(drawn, 0)
      cell.drawn = fits ? drawn : 0
      if (!fits) {
        if (cell.group.visible) {
          cell.group.visible = false
          changed = true
        }
        // A cell not drawn lets its placements go: memory is the budget, and they reload fast.
        if (cell.models.length) {
          release(cell.models.splice(0))
          cell.built = null
          cell.serial = ++serial
        }
        continue
      }
      live += drawn
      if (stale(cell)) pending.push({ entry, cell })
      if (!cell.group.visible) {
        cell.group.visible = true
        changed = true
      }
      // An even thinning: the models walk the instances by a stride (`spreadIndex`).
      cell.models.forEach((model, index) => {
        const visible = index < drawn
        if (model.visible !== visible) {
          model.visible = visible
          changed = true
        }
      })
    }
    if (refused && !clipped)
      host.warn(
        `foliage: ${refused} instances over the budget of ${FOLIAGE_LIVE_BUDGET} are not drawn`,
      )
    clipped = refused > 0
    if (changed) host.onChange()
  }

  return {
    /** The level's foliage types, drawn with the sets of the other sources (`draw`). */
    sync(foliage: LevelFoliage | undefined) {
      // A type with no model yet draws nothing.
      painted = (foliage?.types ?? [])
        .filter(type => type.mesh !== '')
        .map(type => ({
          ...type,
          cullDistance: type.instance.cullDistance,
          densityScaling: type.instance.enableDensityScaling ? 'foliageDensityScale' : undefined,
        }))
      redraw()
    },
    /** What another source draws now, in place of what it drew: `scatter`, `grass`. */
    draw(source: string, sets: readonly DrawnSet[]) {
      if (others.get(source) === sets) return
      others.set(source, sets)
      redraw()
    },
    /** Each frame: the cells the eye now reaches. */
    frame() {
      weigh(false)
      pump()
    },
    /** How many placements stand now, drawn or waiting (`foliage.stats`). */
    stats() {
      let placements = 0
      let visible = 0
      for (const entry of held.values())
        for (const cell of entry.cells.values()) {
          placements += cell.models.length
          if (cell.group.visible) visible += cell.models.filter(model => model.visible).length
        }
      return { placements, visible, budget: FOLIAGE_LIVE_BUDGET, densityScale: lastDensity }
    },
    dispose() {
      for (const entry of held.values()) entry.group.destroy()
      held.clear()
      group.destroy()
    },
  }
}

/** Metres from the eye to the nearest point of a cell, on the ground plane. */
function cellDistance(
  cell: { column: number; row: number },
  eye: { x: number; z: number },
): number {
  const minX = cell.column * FOLIAGE_CELL
  const minZ = cell.row * FOLIAGE_CELL
  const dx = Math.max(minX - eye.x, 0, eye.x - (minX + FOLIAGE_CELL))
  const dz = Math.max(minZ - eye.z, 0, eye.z - (minZ + FOLIAGE_CELL))
  return Math.hypot(dx, dz)
}

/** The share of a cell drawn at `distance`: all before Start, none past End (0 = never culled). */
export function shareAt(distance: number, start: number, end: number): number {
  if (end <= 0) return 1
  if (distance >= end) return 0
  if (distance <= start || start >= end) return 1
  return 1 - (distance - start) / (end - start)
}

/**
 * The share of a set's cell drawn at `distance`: none hidden, its cull distances' share, and of a
 * set with density scaling only its field of `density` of that — the rest of a scalable type's
 * instances are dropped, and the cell's spread keeps what stays even.
 */
export function drawnShare(
  set: Pick<DrawnSet, 'enabled' | 'cullDistance' | 'densityScaling'>,
  distance: number,
  density: FoliageDensity,
): number {
  if (!set.enabled) return 0
  const share = shareAt(distance, set.cullDistance.min, set.cullDistance.max)
  return set.densityScaling ? share * density[set.densityScaling] : share
}

/** A prime stride: steps that far through a cell, its first instances are spread over all of it. */
const SPREAD = 7919

/**
 * Which instance of a cell its `index`-th model draws: a stride through them, so the first models
 * — those a thinned cell keeps — are spread over the whole cell even where the instances lie in
 * rows, as ADS's scatter and the grass grid lay them.
 */
export function spreadIndex(index: number, count: number): number {
  return count % SPREAD === 0 ? index : (index * SPREAD) % count
}
