import type { GrassModelVariety, GrassType } from '@/model/foliage'
import { cellKey, createCellEdit, FOLIAGE_CELL } from '@/model/foliageInstances'
import { infosOf } from '@/model/landscape'
import type { Level } from '@/model/level'
import type { PackedReliefChunk } from '@/model/world'
import { layersOf } from '@/model/worldEdits'
import { enabledTerrains } from '@/shared/domain/world'
import { foliageGroundOf, loadFoliageGround, type FoliageGround } from './foliageGround'
import { alignedTo, areaOf, aroundY, multiply, toEuler, type Area } from './foliageMath'
import { randomScale, randomStream } from './foliageRandom'
import type { DrawnSet } from './foliageSurface'
import type { TerrainFiles } from './terrainFiles'

/**
 * The landscape grass: grown again, cell by cell, around the eye, wherever a terrain's paint layer
 * is painted — kept nowhere, so painting the layer or sculpting the ground changes it at once. A
 * point of a variety's jittered grid is kept where the layer's weight is within the variety's
 * `allowedDensityRange` — above its first, up to its second, as the engine keeps a copy — and beats
 * a random draw from 0 to 1; the instance stands on the terrain, turned and sized as the variety
 * says. Cells are grown nearest first, a few a frame.
 */

/** Cells grown a frame: a 32 m cell at 4 an m² is 4 000 points to read the ground for. */
const CELLS_A_FRAME = 4
/** Where a variety's End Cull Distance is 0, as far as it is grown. */
const UNCULLED_REACH = 200
/** How far the eye moves before the wanted cells are weighed again, in metres. */
const EYE_STEP = 8

/** One cell of one variety: its instances where the layer is painted, from a seed of its own. */
export function grownCell(
  grass: GrassType,
  variety: GrassModelVariety,
  varietyIndex: number,
  column: number,
  row: number,
  ground: FoliageGround,
): PackedReliefChunk | null {
  if (variety.density <= 0) return null
  const random = randomStream(
    (column * 73_856_093) ^ (row * 19_349_663) ^ (varietyIndex * 83_492_791) ^ hashOf(grass.id),
  )
  const cells = createCellEdit({ chunks: [] })
  const minX = column * FOLIAGE_CELL
  const minZ = row * FOLIAGE_CELL
  const points: { x: number; z: number }[] = []
  if (variety.useGrid) {
    // One point per 100 / density m², jittered within its square (the jitter clamped to 0.99).
    const step = Math.sqrt(100 / variety.density)
    const jitter = Math.min(variety.placementJitter, 0.99) * step
    for (let z = minZ + step / 2; z < minZ + FOLIAGE_CELL; z += step)
      for (let x = minX + step / 2; x < minX + FOLIAGE_CELL; x += step)
        points.push({ x: x + (random() - 0.5) * jitter, z: z + (random() - 0.5) * jitter })
  } else {
    const count = Math.round((FOLIAGE_CELL * FOLIAGE_CELL * variety.density) / 100)
    for (let at = 0; at < count; at++)
      points.push({ x: minX + random() * FOLIAGE_CELL, z: minZ + random() * FOLIAGE_CELL })
  }
  const [least, most] = variety.allowedDensityRange
  for (const { x, z } of points) {
    const weight = ground.layerWeight(x, z, grass.layer)
    const draw = random()
    if (weight === null || weight <= least || weight > most || weight < draw) continue
    const hit = ground.trace(x, z, { landscape: true, staticMesh: false })
    if (!hit) continue
    const yaw = variety.randomRotation ? random() * Math.PI * 2 : 0
    const rotation = variety.alignToSurface
      ? multiply(alignedTo(hit.normal, 0), aroundY(yaw))
      : aroundY(yaw)
    const euler = toEuler(rotation)
    cells.add({
      x,
      y: hit.y,
      z,
      rx: euler.x,
      ry: euler.y,
      rz: euler.z,
      ...randomScale(variety, random),
      offset: 0,
      tag: 0,
    })
  }
  const [chunk] = cells.chunks()
  return chunk ?? null
}

/** A string's FNV-1a: a grass type's own share of the seed. */
function hashOf(text: string): number {
  let hash = 0x811c9dc5
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193)
  return hash >>> 0
}

const distanceTo = (column: number, row: number, eye: { x: number; z: number }) => {
  const minX = column * FOLIAGE_CELL
  const minZ = row * FOLIAGE_CELL
  const dx = Math.max(minX - eye.x, 0, eye.x - (minX + FOLIAGE_CELL))
  const dz = Math.max(minZ - eye.z, 0, eye.z - (minZ + FOLIAGE_CELL))
  return Math.hypot(dx, dz)
}

/**
 * The level's grass as the renderer draws it (`foliageSurface.ts`): `sync` takes the level as it
 * changes, `update` the eye each frame, and answers the sets to draw when they changed. A type
 * with density scaling grows `grassDensity()` times denser where that is over 1 (the world's
 * `grassDensityScale`); under 1, the surface thins it.
 */
export function createGrassField(
  files: TerrainFiles,
  onChange: () => void,
  grassDensity: () => number = () => 1,
) {
  let grass: readonly GrassType[] = []
  let terrains: Area[] = []
  let ground: FoliageGround | null = null
  /**
   * Grown cells by `type:variety:column,row`, each with the density it grew at: another one grows
   * it again. Null where nothing grows.
   */
  let grown = new Map<string, { density: number; chunk: PackedReliefChunk | null }>()
  /** The scale the cells were last asked at: a new one grows them again. */
  let lastScale = 1
  let inputs: { grass: unknown; world: unknown; actors: unknown; infos: unknown } | null = null
  let lastEye: { x: number; z: number } | null = null
  let dirty = true
  let serial = 0

  const wantedCells = (variety: GrassModelVariety, eye: { x: number; z: number }) => {
    const reach = variety.cullDistance.max > 0 ? variety.cullDistance.max : UNCULLED_REACH
    const out: { column: number; row: number; distance: number }[] = []
    for (const area of terrains) {
      const c0 = Math.floor(Math.max(area.minX, eye.x - reach) / FOLIAGE_CELL)
      const c1 = Math.floor(Math.min(area.maxX, eye.x + reach) / FOLIAGE_CELL)
      const r0 = Math.floor(Math.max(area.minZ, eye.z - reach) / FOLIAGE_CELL)
      const r1 = Math.floor(Math.min(area.maxZ, eye.z + reach) / FOLIAGE_CELL)
      for (let row = r0; row <= r1; row++)
        for (let column = c0; column <= c1; column++) {
          const distance = distanceTo(column, row, eye)
          if (distance <= reach) out.push({ column, row, distance })
        }
    }
    return out.sort((a, b) => a.distance - b.distance)
  }

  return {
    /** The level as it stands: its grass, terrains and paint, read again when one changes. */
    sync(level: Level) {
      const next = {
        grass: level.foliage?.grass,
        world: level.world,
        actors: level.actors,
        // The blends in the Layer Infos settle the weights the grass grows by.
        infos: infosOf(level),
      }
      if (
        inputs &&
        inputs.grass === next.grass &&
        inputs.world === next.world &&
        inputs.actors === next.actors &&
        inputs.infos === next.infos
      )
        return
      inputs = next
      // The blades are the engine's to grow (`bladesField.ts`): a type of blades alone grows none here.
      grass = (level.foliage?.grass ?? []).filter(
        one => one.enabled && one.varieties.some(variety => variety.kind === 'model'),
      )
      terrains = enabledTerrains(layersOf(level)).map(areaOf)
      grown = new Map()
      ground = null
      dirty = true
      if (!grass.length) return
      const mine = ++serial
      void loadFoliageGround(level, files).then(() => {
        if (mine !== serial) return
        ground = foliageGroundOf(level, files)
        dirty = true
        onChange()
      })
    },
    /** The sets to draw for an eye, or null when they are what was drawn last. */
    update(eye: { x: number; z: number } | null): readonly DrawnSet[] | null {
      if (!eye) return null
      const scale = Math.max(grassDensity(), 1)
      const moved = !lastEye || Math.hypot(eye.x - lastEye.x, eye.z - lastEye.z) >= EYE_STEP
      if (!dirty && !moved && scale === lastScale) return null
      lastScale = scale
      if (!grass.length) {
        dirty = false
        return []
      }
      if (!ground) return null
      lastEye = { x: eye.x, z: eye.z }
      let budget = CELLS_A_FRAME
      let pending = false
      const wanted = new Set<string>()
      const sets: DrawnSet[] = []
      for (const type of grass)
        type.varieties.forEach((variety, index) => {
          // Its rank among every variety stays its seed, blades between or not.
          if (variety.kind !== 'model') return
          const density = type.enableDensityScaling ? variety.density * scale : variety.density
          const grows = density === variety.density ? variety : { ...variety, density }
          const chunks: PackedReliefChunk[] = []
          for (const { column, row } of wantedCells(variety, eye)) {
            const key = `${type.id}:${index}:${cellKey(column, row)}`
            wanted.add(key)
            let cell = grown.get(key)
            if (cell?.density !== density) {
              // Out of budget, a cell grown at another density stays drawn until its turn.
              if (budget <= 0 || !ground) pending = true
              else {
                budget -= 1
                cell = { density, chunk: grownCell(type, grows, index, column, row, ground) }
                grown.set(key, cell)
              }
            }
            if (cell?.chunk) chunks.push(cell.chunk)
          }
          sets.push({
            id: `grass:${type.id}:${index}`,
            name: type.name,
            mesh: variety.mesh,
            enabled: type.enabled,
            cullDistance: variety.cullDistance,
            instances: { chunks },
            densityScaling: type.enableDensityScaling ? 'grassDensityScale' : undefined,
            castShadow: variety.castShadow,
          })
        })
      // Cells far behind go: a roaming eye would otherwise keep every cell it ever passed.
      if (grown.size > wanted.size * 2 + 256)
        for (const key of [...grown.keys()]) if (!wanted.has(key)) grown.delete(key)
      // What is still to grow keeps the next frames asking.
      dirty = pending
      return sets
    },
    /** Whether cells near the eye are still to grow: the view should draw another frame. */
    growing(): boolean {
      return dirty
    },
  }
}
