import type {
  DensityFalloff,
  FoliageBlockingVolume,
  FoliageType,
  FoliageVolume,
} from '@/model/foliage'
import { instanceOn, placementFits } from './foliageBrushOps'
import type { FoliageFilters, FoliageGround } from '@/runtime/foliageGround'
import { randomStream, type Random } from '@/runtime/foliageRandom'
import { createCellEdit, type FoliageInstance } from '@/model/foliageInstances'
import { containsXZ } from '@/shared/domain/relief'
import { curveAt } from '@/model/curve'
import { clamp } from '@shared/numeric'
import { areaOf, inArea, type Area } from '@/runtime/foliageMath'

/**
 * The procedural foliage simulation: seeds spread over a volume, then every step each plant ages,
 * grows by its scale curve and casts new seeds around it; where two overlap — their collision
 * radii, or one in the other's shade — the weaker goes (lower Overlap Priority, then younger, then
 * smaller). Shade-loving types grow in a second pass, among the others. The whole volume is one
 * tile, so no seam repeats; the seed still decides all.
 */

type Plant = { type: FoliageType; x: number; z: number; age: number; scale: number }

/** The scale for an age: the Scale Curve at the age over Max Age (1 with none) sets it. */
export function scaleForAge(type: FoliageType, age: number): number {
  const { maxAge, proceduralScale, scaleCurve } = type.procedural
  const time = maxAge === 0 ? 1 : clamp(age / maxAge, 0, 1)
  return (
    proceduralScale.min + (proceduralScale.max - proceduralScale.min) * curveAt(scaleCurve, time)
  )
}

/** A position's own stream: the same spot draws the same each time. */
const positionStream = (x: number, z: number): Random =>
  randomStream(Math.floor(x * 73_856_093) ^ Math.floor(z * 19_349_663))

type Rect = { origin: { x: number; z: number }; size: { x: number; z: number } }

/**
 * The density falloff: with the curve on, a point is let go unless a
 * draw of its own falls under the curve at its distance from the box's centre over the box's
 * largest half-extent.
 */
export function falloffFilters(falloff: DensityFalloff, box: Rect, x: number, z: number): boolean {
  if (!falloff.useCurve) return false
  const reach = Math.max(box.size.x, box.size.z) / 2
  const distance = Math.hypot(
    x - (box.origin.x + box.size.x / 2),
    z - (box.origin.z + box.size.z / 2),
  )
  const unit = reach > 0 ? Math.min(distance / reach, 1) : 1
  const keep = clamp(curveAt(falloff.curve, unit), 0, 1)
  return keep < 1 && positionStream(x, z)() > keep
}

/**
 * Whether a blocking volume refuses a plant of `volumeId` at (x, z): one that names this volume
 * or none, and holds the point — at once without its falloff curve, else as the curve lets go.
 */
export function blockedAt(
  blocking: readonly FoliageBlockingVolume[],
  volumeId: string,
  x: number,
  z: number,
): boolean {
  return blocking.some(
    box =>
      (box.volume === null || box.volume === volumeId) &&
      containsXZ(box, x, z) &&
      (!box.densityFalloff.useCurve || falloffFilters(box.densityFalloff, box, x, z)),
  )
}

/** A normal draw clamped to ±1.64 σ: a spread with no far outlier. */
function gaussian(random: Random): number {
  const u = Math.max(random(), 1e-9)
  const v = random()
  const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
  return clamp(z, -1.64, 1.64)
}

const reach = (plant: Plant) => plant.type.procedural.collisionRadius * plant.scale
const shade = (plant: Plant) => plant.type.procedural.shadeRadius * plant.scale

/** Whether `a` beats `b` where they overlap: the fitter plant stays. */
function wins(a: Plant, b: Plant): boolean {
  const pa = a.type.procedural.overlapPriority
  const pb = b.type.procedural.overlapPriority
  if (pa !== pb) return pa > pb
  if (a.age !== b.age) return a.age > b.age
  return a.scale >= b.scale
}

/** A grid of the live plants, rebuilt each step: neighbours are found in nine cells, not all. */
function gridOf(plants: readonly Plant[], cell: number) {
  const cells = new Map<string, Plant[]>()
  const key = (x: number, z: number) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`
  for (const plant of plants) {
    const k = key(plant.x, plant.z)
    const list = cells.get(k)
    if (list) list.push(plant)
    else cells.set(k, [plant])
  }
  return {
    near(x: number, z: number, radius: number): Plant[] {
      const out: Plant[] = []
      const span = Math.ceil(radius / cell)
      const cx = Math.floor(x / cell)
      const cz = Math.floor(z / cell)
      for (let dz = -span; dz <= span; dz++)
        for (let dx = -span; dx <= span; dx++)
          out.push(...(cells.get(`${cx + dx},${cz + dz}`) ?? []))
      return out
    },
  }
}

/** Keeps the plants nothing beats; `blockers` always win and never die. */
function resolveOverlaps(plants: Plant[], blockers: readonly Plant[] = []): Plant[] {
  const all = [...blockers, ...plants]
  const widest = all.reduce((most, plant) => Math.max(most, reach(plant), shade(plant)), 0.01)
  const grid = gridOf(all, widest * 2)
  const dead = new Set<Plant>()
  const blocking = new Set(blockers)
  for (const plant of plants) {
    if (dead.has(plant)) continue
    for (const other of grid.near(plant.x, plant.z, widest * 2)) {
      if (other === plant || dead.has(other)) continue
      const distance = Math.hypot(other.x - plant.x, other.z - plant.z)
      const collides = distance < reach(plant) + reach(other)
      const shaded =
        (distance < shade(other) + reach(plant) && !plant.type.procedural.canGrowInShade) ||
        (distance < shade(plant) + reach(other) && !other.type.procedural.canGrowInShade)
      if (!collides && !shaded) continue
      const plantLoses = blocking.has(other) || !wins(plant, other)
      if (plantLoses) {
        dead.add(plant)
        break
      }
      if (!blocking.has(other)) dead.add(other)
    }
  }
  return plants.filter(plant => !dead.has(plant))
}

function seedsOf(types: readonly FoliageType[], area: Area, random: Random): Plant[] {
  const width = area.maxX - area.minX
  const depth = area.maxZ - area.minZ
  const plants: Plant[] = []
  for (const type of types) {
    const { initialSeedDensity, maxInitialAge, maxInitialSeedOffset, distributionSeed } =
      type.procedural
    const own = randomStream((distributionSeed ^ Math.floor(random() * 0x7fffffff)) >>> 0)
    // Seeds per 10 m, squared: per 10 m × 10 m.
    const count = Math.round((initialSeedDensity * initialSeedDensity * width * depth) / 100)
    for (let at = 0; at < count; at++) {
      const age = own() * maxInitialAge
      const offset = maxInitialSeedOffset * own()
      const angle = own() * Math.PI * 2
      plants.push({
        type,
        x: area.minX + own() * width + Math.cos(angle) * offset,
        z: area.minZ + own() * depth + Math.sin(angle) * offset,
        age,
        scale: scaleForAge(type, age),
      })
    }
  }
  return plants
}

function grow(
  plants: Plant[],
  steps: number,
  random: Random,
  area: Area,
  blockers: readonly Plant[] = [],
): Plant[] {
  let live = resolveOverlaps(plants, blockers)
  for (let step = 0; step < steps; step++) {
    const born: Plant[] = []
    for (const plant of live) {
      const { maxAge, seedsPerStep, averageSpreadDistance, spreadVariance, numSteps } =
        plant.type.procedural
      if (step >= numSteps) continue
      plant.age = Math.min(plant.age + 1, maxAge)
      plant.scale = scaleForAge(plant.type, plant.age)
      for (let seed = 0; seed < seedsPerStep; seed++) {
        const distance = reach(plant) + averageSpreadDistance + gaussian(random) * spreadVariance
        const angle = random() * Math.PI * 2
        const x = plant.x + Math.cos(angle) * Math.max(distance, 0)
        const z = plant.z + Math.sin(angle) * Math.max(distance, 0)
        if (!inArea(area, x, z)) continue
        born.push({ type: plant.type, x, z, age: 0, scale: scaleForAge(plant.type, 0) })
      }
    }
    live = resolveOverlaps([...live, ...born], blockers)
  }
  return live
}

/** The plants a volume grows, before they meet the ground. */
export function simulate(types: readonly FoliageType[], area: Area, seed: number): Plant[] {
  const random = randomStream(seed)
  const steps = types.reduce((most, type) => Math.max(most, type.procedural.numSteps), 0)
  const sunny = types.filter(
    type => !(type.procedural.canGrowInShade && type.procedural.spawnsInShade),
  )
  const shady = types.filter(
    type => type.procedural.canGrowInShade && type.procedural.spawnsInShade,
  )
  const first = grow(seedsOf(sunny, area, random), steps, random, area)
  if (!shady.length) return first
  return [...first, ...grow(seedsOf(shady, area, random), steps, random, area, first)]
}

/**
 * Resimulate: what the volume placed before goes; the new plants a type's density falloff or a
 * blocking volume lets go are dropped, the others land on the ground
 * through each type's placement rules, keep the scale of their age and a Z offset fixed by their
 * position, and are tagged with the volume.
 */
export function resimulateVolume(
  volume: FoliageVolume,
  types: readonly FoliageType[],
  ground: FoliageGround,
  blocking: readonly FoliageBlockingVolume[] = [],
): Map<string, FoliageType['instances']> {
  const area = areaOf(volume)
  const filters: FoliageFilters = {
    landscape: volume.surfaces.landscape,
    staticMesh: volume.surfaces.staticMesh,
  }
  const plants = simulate(types, area, volume.seed)
  const out = new Map<string, FoliageType['instances']>()
  for (const type of types) {
    const cells = createCellEdit(type.instances)
    cells.remove(cells.tagged(volume.tag))
    for (const plant of plants) {
      if (plant.type.id !== type.id) continue
      if (falloffFilters(type.procedural.densityFalloff, volume, plant.x, plant.z)) continue
      if (blockedAt(blocking, volume.id, plant.x, plant.z)) continue
      const hit = ground.trace(plant.x, plant.z, filters)
      if (!hit) continue
      // A position's own stream: the same plant lands the same way on every resimulation.
      const random = positionStream(plant.x, plant.z)
      if (placementFits(type, plant.x, plant.z, hit, ground, random) === null) continue
      const placed: FoliageInstance = instanceOn(
        {
          ...type,
          painting: {
            ...type.painting,
            scaling: 'uniform',
            scaleX: { min: plant.scale, max: plant.scale },
          },
        },
        plant.x,
        plant.z,
        hit,
        random,
        volume.tag,
      )
      cells.add(placed)
    }
    out.set(type.id, { chunks: cells.chunks() })
  }
  return out
}
