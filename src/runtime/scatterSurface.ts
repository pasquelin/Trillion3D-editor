import type { Object3D, World } from 'trillion3d'
import type { ScatterLayer, WorldLayer } from '@/model/world'
import { createCellEdit } from '@/model/foliageInstances'
import { getHeightAt, type ReliefHeightLayer } from '@/shared/domain/relief'
import { layerRegion, scatterLayerRebuildOf } from '@/shared/domain/scatterFollow'
import {
  scatterPosesOf,
  type ScatterGround,
  type ScatterPose,
} from '@/shared/domain/scatterGenerate'
import { FLAT_SCATTER_GROUND, scatterGroundOf } from '@/shared/domain/scatterGround'
import { enabledScatters, enabledTerrains } from '@/shared/domain/world'
import type { Engine } from '@/engine/loadEngine'
import type { AssetSource } from './build'
import type { DrawnSet } from './foliageSurface'
import type { TerrainFiles } from './terrainFiles'
import { workFor } from './worldWork'
import { messageOf } from '@shared/guards'

/**
 * The props scatter layers place. The poses are AI Desktop Studio's own (`scatterGenerate.ts`),
 * read on the terrains as they stand; a layer is placed again when its rules, its mask or the
 * ground under it change, a moment after the last change so a stroke does not re-place props on
 * every dab. What changes is the drawing: a layer hands its poses, one set per model, to the
 * foliage's cell renderer (`foliageSurface.ts`), as ADS's `scatterRender` cuts them into cells
 * shown by distance — no layer is cut short at a fixed count any more; the renderer's budget
 * keeps the nearest cells.
 */

/** The most poses `terrain.scatterPoses` lists at once. */
export const SCATTER_DRAW_CAP = 4000

/** ADS's `SCATTER_DISTANCE` (`renderPolicy.ts`): no scatter cell is drawn past 1 000 m. */
const SCATTER_DISTANCE = 1000

const SETTLE_MS = 250

type ScatterHost = {
  engine: Engine
  /** The world that waits for its props to be placed (`worldSettled`). */
  world?: World
  scene: { load(url: string): Promise<Object3D> }
  assets: AssetSource
  files: TerrainFiles
  onChange(): void
  warn(text: string): void
}

type Placed = { layer: ScatterLayer; ground: readonly unknown[]; sets: readonly DrawnSet[] }

export function createScatterSurface(_root: Object3D, host: ScatterHost) {
  const placed = new Map<string, Placed>()
  const listeners = new Set<(sets: readonly DrawnSet[]) => void>()
  let latest: readonly WorldLayer[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  /** Ends the wait for the layers asked for, once placed or let go. */
  let placedNow: (() => void) | null = null
  const endWait = () => {
    placedNow?.()
    placedNow = null
  }

  const ground = (layers: readonly WorldLayer[]): ScatterGround => {
    const terrains = terrainsOf(layers, host.files)
    return terrains.length ? scatterGroundOf(terrains) : FLAT_SCATTER_GROUND
  }

  const drawn = () => [...placed.values()].flatMap(held => held.sets)

  /** Bumped by each sync and by the end: a wait for heights overtaken places nothing. */
  let asked = 0

  /** The terrains' heights the props stand on, still to be read; none for props on none. */
  const unread = (): Promise<unknown>[] =>
    enabledScatters(latest).length === 0
      ? []
      : enabledTerrains(latest)
          .map(terrain => terrain.heightmap.assetId)
          .filter(path => !host.files.heightmap(path))
          .map(path => host.files.loadHeightmap(path))

  const settle = async () => {
    timer = null
    const mine = asked
    try {
      const heights = unread()
      // One that cannot be read is said by its terrain (`terrainSurface.ts`): placed without it.
      if (heights.length > 0) await Promise.allSettled(heights)
      if (mine === asked) place()
    } catch (error) {
      host.warn(`scatter: ${messageOf(error)}`)
    } finally {
      if (mine === asked) endWait()
    }
  }

  const place = () => {
    const layers = latest
    const wanted = enabledScatters(layers)
    const ids = new Set(wanted.map(layer => layer.id))
    let changed = false
    for (const id of [...placed.keys()]) {
      if (ids.has(id)) continue
      placed.delete(id)
      changed = true
    }
    for (const layer of wanted) {
      const under = groundUnder(layer, layers)
      const held = placed.get(layer.id)
      if (held && !replaced(held, layer, under)) continue
      const poses = scatterPosesOf(layer, layerRegion(layer), ground(layers))
      placed.set(layer.id, { layer, ground: under, sets: setsOf(layer, poses) })
      changed = true
    }
    if (!changed) return
    const sets = drawn()
    for (const listener of listeners) listener(sets)
    host.onChange()
  }

  return {
    sync(layers: readonly WorldLayer[]) {
      latest = layers
      asked += 1
      if (timer) clearTimeout(timer)
      const now = placed.size === 0
      timer = setTimeout(() => void settle(), now ? 0 : SETTLE_MS)
      placedNow ??= workFor(host.world)
    },
    /** Hears the props to draw, at once with what stands now, and each time a layer is placed. */
    onPlaced(listener: (sets: readonly DrawnSet[]) => void): () => void {
      listeners.add(listener)
      listener(drawn())
      return () => listeners.delete(listener)
    },
    /** The props as the layers place them now, without drawing them (`terrain.scatterPoses`). */
    poses(layer: ScatterLayer, layers: readonly WorldLayer[]): readonly ScatterPose[] {
      return scatterPosesOf(layer, layerRegion(layer), ground(layers))
    },
    dispose() {
      asked += 1
      if (timer) clearTimeout(timer)
      endWait()
      placed.clear()
      for (const listener of listeners) listener([])
      listeners.clear()
    },
  }
}

/** A layer's poses as the renderer takes them: one set per model, cut into its cells. */
function setsOf(layer: ScatterLayer, poses: readonly ScatterPose[]): DrawnSet[] {
  const byModel = new Map<string, ReturnType<typeof createCellEdit>>()
  for (const pose of poses) {
    let cells = byModel.get(pose.assetId)
    if (!cells) {
      cells = createCellEdit({ chunks: [] })
      byModel.set(pose.assetId, cells)
    }
    cells.add({
      x: pose.x,
      y: pose.y,
      z: pose.z,
      rx: pose.rotation.x,
      ry: pose.rotation.y,
      rz: pose.rotation.z,
      sx: pose.scale,
      sy: pose.scale,
      sz: pose.scale,
      offset: 0,
      tag: 0,
    })
  }
  return [...byModel].map(([mesh, cells]) => ({
    id: `scatter:${layer.id}:${mesh}`,
    name: layer.name,
    mesh,
    enabled: true,
    cullDistance: { min: SCATTER_DISTANCE, max: SCATTER_DISTANCE },
    instances: { chunks: cells.chunks() },
  }))
}

/** The terrains as height layers, those whose heightmap is decoded. */
function terrainsOf(
  layers: readonly WorldLayer[],
  files: TerrainFiles,
): readonly ReliefHeightLayer[] {
  return enabledTerrains(layers).flatMap(terrain => {
    const samples = files.heightmap(terrain.heightmap.assetId)
    return samples ? [{ ...terrain, samples }] : []
  })
}

/** World Y of the terrains at (x, z), or null off every terrain. */
export function terrainHeightAt(
  layers: readonly WorldLayer[],
  files: TerrainFiles,
  x: number,
  z: number,
): number | null {
  return getHeightAt(terrainsOf(layers, files), x, z)
}

/**
 * What the props of a layer stand on: the terrains' fields, unless it does not follow the relief.
 * Kept by reference — an edit replaces only what it changes, and an edit list weighs megabytes.
 */
function groundUnder(layer: ScatterLayer, layers: readonly WorldLayer[]): readonly unknown[] {
  if (layer.followRelief === 'none') return []
  return enabledTerrains(layers).flatMap(terrain => [
    terrain.heightmap,
    terrain.origin,
    terrain.size,
    terrain.elevation,
    terrain.edits,
  ])
}

/** Whether a layer's props are placed again: it changed what it draws, or its ground moved. */
function replaced(held: Placed, layer: ScatterLayer, under: readonly unknown[]): boolean {
  return (
    scatterLayerRebuildOf(held.layer, layer).kind !== 'none' ||
    under.length !== held.ground.length ||
    under.some((part, at) => part !== held.ground[at])
  )
}
