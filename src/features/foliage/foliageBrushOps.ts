import type { FoliagePlacement, FoliageType } from '@/model/foliage'
import { modelBoxOf } from '@/model/foliageBounds'
import type { FoliageFilters, FoliageGround, GroundHit } from '@/runtime/foliageGround'
import { interpolate, randomScale, type Random } from '@/runtime/foliageRandom'
import type { ActorTriangle } from '@/runtime/foliageTrace'
import { OFF_GROUND_THRESHOLD } from './foliageDefaults'
import type { ReapplyFlag } from './foliageStore'
import {
  isRemoved,
  type CellEdit,
  type FoliageInstance,
  type InstanceRef,
} from '@/model/foliageInstances'
import {
  alignedTo,
  apply,
  aroundX,
  aroundY,
  boxAround,
  fromEuler,
  inArea,
  type Area,
  multiply,
  tiltOf,
  toEuler,
  upOf,
  yawOf,
  type Mat3,
  type WorldBox,
} from '@/runtime/foliageMath'
import { DEG, normalize, type V3 } from '@shared/vec3'

/**
 * The foliage brush, as pure functions over one type's cells: Paint fills a brush up to the type's
 * density, Erase thins it down to the Erase Density, Reapply rewrites what is under it, Single
 * places one, Fill covers a whole terrain or a box or plane actor, and the selection tools pick
 * instances. The ground and the dice are handed in, so a test drives every rule without a terrain
 * or a renderer.
 */

/** Ten weight buckets, as `NUM_INSTANCE_BUCKETS`: a half-painted layer fills to half density. */
const BUCKETS = 10

export type Brush = { x: number; z: number; radius: number }

/** A placed instance's rotation: pitch, yaw, then the ground's tilt. */
function rotationOf(type: FoliageType, normal: V3, random: Random, yaw?: number) {
  const { randomPitchAngle, randomYaw, alignToNormal, alignMaxAngle } = type.placement
  const pitch = random() * randomPitchAngle * DEG
  const turn = yaw ?? (randomYaw ? random() * Math.PI * 2 : 0)
  const own = multiply(aroundY(turn), aroundX(pitch))
  return alignToNormal ? multiply(alignedTo(normal, alignMaxAngle), own) : own
}

/** One instance standing on `hit`, its Z offset applied along its own up. */
export function instanceOn(
  type: FoliageType,
  x: number,
  z: number,
  hit: GroundHit,
  random: Random,
  tag = 0,
): FoliageInstance {
  const scale = randomScale(type.painting, random)
  const offset = interpolate(type.placement.zOffset, random())
  const rotation = rotationOf(type, hit.normal, random)
  return { ...posed(rotation, { x, y: hit.y, z }, offset * scale.sy), ...scale, offset, tag }
}

/** Where an instance turned by `rotation` stands: `lift` metres along its own up off `foot`. */
function posed(
  rotation: Mat3,
  foot: V3,
  lift: number,
): Pick<FoliageInstance, 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz'> {
  const along = apply(rotation, { x: 0, y: lift, z: 0 })
  const euler = toEuler(rotation)
  return {
    x: foot.x + along.x,
    y: foot.y + along.y,
    z: foot.z + along.z,
    rx: euler.x,
    ry: euler.y,
    rz: euler.z,
  }
}

/** The refs' instances still standing, every one read before any of them moves cell. */
function liveRefs(cells: CellEdit, refs: readonly InstanceRef[]) {
  return refs.flatMap(ref => {
    const instance = cells.get(ref)
    return instance && !isRemoved(instance) ? [{ ref, instance }] : []
  })
}

/**
 * Average Normal: the hit's normal summed with those of `averageNormalSampleCount` more traces at
 * random within the model's foot — with Single Component, only those that meet what the first one
 * met — made unit again. Both the slope test and the alignment then read it.
 */
export function averagedHit(
  type: FoliageType,
  x: number,
  z: number,
  hit: GroundHit,
  ground: FoliageGround,
  filters: FoliageFilters,
  random: Random,
): GroundHit {
  const { averageNormal, averageNormalSampleCount, averageNormalSingleComponent } = type.placement
  if (!averageNormal || averageNormalSampleCount <= 0) return hit
  const box = modelBoxOf(type.mesh)
  // `LowBoundOriginRadius.Z`, half the diagonal of the model's foot; its box stands in for it.
  const reach = Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) / 2
  const sum = { ...hit.normal }
  for (let at = 0; at < averageNormalSampleCount; at++) {
    const spot = pointIn({ x, z, radius: reach }, random)
    const sample = ground.trace(spot.x, spot.z, filters)
    if (!sample || (averageNormalSingleComponent && sample.component !== hit.component)) continue
    sum.x += sample.normal.x
    sum.y += sample.normal.y
    sum.z += sample.normal.z
  }
  return { ...hit, normal: normalize(sum) }
}

/** The slope test: the normal's angle from up within the type's range. */
const slopeFits = (type: FoliageType, normal: V3) => {
  const tilt = tiltOf(normal)
  const { min, max } = type.placement.groundSlopeAngle
  return tilt >= min - 1e-4 && tilt <= max + 1e-4
}

const heightFits = (type: FoliageType, y: number) =>
  y >= type.placement.height.min && y <= type.placement.height.max

/**
 * The landscape layer test a painted point passes: a point on an included layer is kept
 * in proportion to its weight (never under the minimum), one on an excluded layer never. Returns
 * the weight it was kept at, or null when refused.
 */
function layerWeightFits(
  type: FoliageType,
  x: number,
  z: number,
  ground: FoliageGround,
  random: Random,
): number | null {
  const { landscapeLayers, exclusionLandscapeLayers, minimumLayerWeight } = layerRulesOf(
    type,
    ground,
  )
  for (const channel of exclusionLandscapeLayers)
    if ((ground.layerWeight(x, z, channel) ?? 0) >= 1e-6) return null
  if (!landscapeLayers.length) return 1
  const weight = layerWeightOf(type, ground, x, z)
  return weight < Math.max(1e-6, minimumLayerWeight, random()) ? null : weight
}

type LayerRules = Pick<
  FoliagePlacement,
  'landscapeLayers' | 'exclusionLandscapeLayers' | 'minimumLayerWeight'
>

/** Each ground's reading of each type's placement, made once: it is asked at every point tried. */
const rulesRead = new WeakMap<FoliageGround, WeakMap<FoliagePlacement, LayerRules>>()

/**
 * A type's rules on the paint layers as `ground` judges them: a field it gives no effect to
 * (`unruled`, the terrain switched off) read as unset — no layer asked for, none excluded, no
 * least weight —, the type keeping what it holds.
 */
function layerRulesOf({ placement }: FoliageType, ground: FoliageGround): LayerRules {
  const { unruled } = ground
  if (!unruled?.size) return placement
  let read = rulesRead.get(ground)
  if (!read) rulesRead.set(ground, (read = new WeakMap()))
  const held = read.get(placement)
  if (held) return held
  const ruled = (field: keyof LayerRules) => !unruled.has(field)
  const rules: LayerRules = {
    landscapeLayers: ruled('landscapeLayers') ? placement.landscapeLayers : [],
    exclusionLandscapeLayers: ruled('exclusionLandscapeLayers')
      ? placement.exclusionLandscapeLayers
      : [],
    minimumLayerWeight: ruled('minimumLayerWeight') ? placement.minimumLayerWeight : 0,
  }
  read.set(placement, rules)
  return rules
}

/** The heaviest of the type's landscape layers at (x, z): what a painted point is kept by. */
function layerWeightOf(type: FoliageType, ground: FoliageGround, x: number, z: number): number {
  let weight = 0
  for (const channel of layerRulesOf(type, ground).landscapeLayers)
    weight = Math.max(weight, ground.layerWeight(x, z, channel) ?? 0)
  return weight
}

/** Whether a hit passes the type's height, slope and layers; the weight it passed at. */
export function placementFits(
  type: FoliageType,
  x: number,
  z: number,
  hit: GroundHit,
  ground: FoliageGround,
  random: Random,
): number | null {
  if (!heightFits(type, hit.y) || !slopeFits(type, hit.normal)) return null
  return layerWeightFits(type, x, z, ground, random)
}

/** A uniform point of the brush's disc. */
function pointIn(brush: Brush, random: Random): { x: number; z: number } {
  const angle = random() * Math.PI * 2
  const distance = Math.sqrt(random()) * brush.radius
  return { x: brush.x + Math.cos(angle) * distance, z: brush.z + Math.sin(angle) * distance }
}

/** How many instances a disc of `radius` holds at `density` per 10 m × 10 m. */
export const discTarget = (radius: number, density: number): number =>
  (Math.PI * radius * radius * density) / 100

/** A count to place: below one, one with that chance, so a small brush still paints a sparse type. */
const countFor = (wanted: number, random: Random): number =>
  wanted > 1 ? Math.round(wanted) : random() < wanted ? 1 : 0

type PlaceContext = {
  type: FoliageType
  cells: CellEdit
  filters: FoliageFilters
  ground: FoliageGround
  random: Random
}

/** The ground under (x, z) as the type takes it, its normal averaged; the layer weight it fits at. */
function fittingHit(
  { type, filters, ground, random }: PlaceContext,
  x: number,
  z: number,
): { hit: GroundHit; weight: number } | null {
  const traced = ground.trace(x, z, filters)
  if (!traced) return null
  const hit = averagedHit(type, x, z, traced, ground, filters, random)
  const weight = placementFits(type, x, z, hit, ground, random)
  return weight === null ? null : { hit, weight }
}

/** Whether a spot keeps the type's Radius from what stands and from what this pass placed. */
function spaced(
  { type, cells }: PlaceContext,
  x: number,
  z: number,
  pending: readonly { x: number; z: number }[] = [],
): boolean {
  const radius = type.painting.radius
  if (radius <= 0) return true
  if (cells.anyWithin(x, z, radius)) return false
  return !pending.some(other => Math.hypot(other.x - x, other.z - z) < radius)
}

/** One instance standing on `hit`, added when the world collision lets it be. */
function placeOn(
  { type, cells, filters, ground, random }: PlaceContext,
  x: number,
  z: number,
  hit: GroundHit,
): boolean {
  const instance = instanceOn(type, x, z, hit, random)
  if (!worldAllows(type, instance, ground, filters)) return false
  cells.add(instance)
  return true
}

/** One instance at (x, z) if the type's rules, its Radius and the world collision allow it. */
function tryPlace(context: PlaceContext, x: number, z: number): boolean {
  const fit = fittingHit(context, x, z)
  return fit !== null && spaced(context, x, z) && placeOn(context, x, z, fit.hit)
}

type PaintInput = {
  type: FoliageType
  cells: CellEdit
  brush: Brush
  /** The brush's Paint Density, 0..1. */
  paintDensity: number
  filters: FoliageFilters
  ground: FoliageGround
  random: Random
  /** Tablet pressure, 1 with a mouse. */
  pressure?: number
}

/** The brush's share of the type's density, minus what already stands under it. */
export function paintDab(input: PaintInput): number {
  const { type, brush, paintDensity, random } = input
  return addForBrush(
    input,
    countFor(discTarget(brush.radius, type.painting.density * paintDensity), random),
  )
}

/**
 * Paint: up to `desired` under the brush, less what already stands there, drawn
 * at random points that pass the type's rules and keep its Radius apart.
 */
function addForBrush(input: Omit<PaintInput, 'paintDensity'>, desired: number): number {
  const { type, cells, brush, ground, random, pressure = 1 } = input
  const existing = cells.inside(brush)
  if (desired <= existing.length) return 0

  const buckets = new Array<number>(BUCKETS).fill(0)
  const layered = layerRulesOf(type, ground).landscapeLayers.length > 0
  if (layered) {
    for (const { instance } of existing) {
      const weight = layerWeightOf(type, ground, instance.x, instance.z)
      buckets[Math.round(weight * (BUCKETS - 1))] += 1
    }
  } else buckets[BUCKETS - 1] = existing.length

  const potential: { x: number; z: number; hit: GroundHit }[][] = Array.from(
    { length: BUCKETS },
    () => [],
  )
  const pending: { x: number; z: number }[] = []
  for (let attempt = 0; attempt < desired; attempt++) {
    const { x, z } = pointIn(brush, random)
    const fit = fittingHit(input, x, z)
    if (!fit || !spaced(input, x, z, pending)) continue
    pending.push({ x, z })
    const bucket = layered ? Math.round(fit.weight * (BUCKETS - 1)) : BUCKETS - 1
    potential[bucket]?.push({ x, z, hit: fit.hit })
  }

  let added = 0
  potential.forEach((bucket, index) => {
    const fraction = (index + 1) / BUCKETS
    const more = Math.min(
      bucket.length,
      Math.max(0, Math.round(fraction * (bucket.length - (buckets[index] ?? 0)) * pressure)),
    )
    for (const candidate of bucket.slice(0, more))
      if (placeOn(input, candidate.x, candidate.z, candidate.hit)) added += 1
  })
  return added
}

/** Thins the brush down to the Erase Density's share of the type's density. */
export function eraseDab(input: {
  type: FoliageType
  cells: CellEdit
  brush: Brush
  eraseDensity: number
  random: Random
  pressure?: number
}): number {
  const { type, brush, eraseDensity } = input
  return removeForBrush(
    input,
    Math.round(discTarget(brush.radius, type.painting.density * eraseDensity)),
  )
}

/** Erase: down to `keep` under the brush, the removed ones drawn at random. */
function removeForBrush(
  input: { cells: CellEdit; brush: Brush; random: Random; pressure?: number },
  keep: number,
): number {
  const { cells, brush, random, pressure = 1 } = input
  const inside = cells.inside(brush)
  const count = Math.round((inside.length - keep) * pressure)
  if (count <= 0) return 0
  const pool = [...inside]
  // Drawing the removed ones is the same as keeping a random subset and removing the rest.
  const gone: InstanceRef[] = []
  for (let at = 0; at < count && pool.length; at++) {
    const pick = Math.floor(random() * pool.length)
    const [chosen] = pool.splice(pick, 1)
    if (chosen) gone.push(chosen.ref)
  }
  cells.remove(gone)
  return gone.length
}

/**
 * Reapply: rotation, scale and offset are drawn again from the type's settings
 * as they now stand; the filters take away what no longer passes. `done` holds what this stroke
 * already reapplied, so a stroke rewrites an instance once. With Density, the brush first holds
 * the Density Adjustment Factor times what `snapshot` (the cells as the stroke found them) held
 * under it, painted or thinned as Paint and Erase do.
 */
export function reapplyDab(input: {
  type: FoliageType
  cells: CellEdit
  brush: Brush
  flags: ReadonlySet<ReapplyFlag>
  filters: FoliageFilters
  ground: FoliageGround
  random: Random
  done: Set<string>
  snapshot?: CellEdit
  pressure?: number
}): { changed: number; removed: number; added: number } {
  const { type, cells, brush, flags, filters, ground, random, done } = input
  const gone: InstanceRef[] = []
  const kept: { x: number; z: number }[] = []
  let changed = 0
  let added = 0
  let thinned = 0
  const idOf = (instance: FoliageInstance) => `${instance.x.toFixed(3)},${instance.z.toFixed(3)}`
  const factor = type.painting.densityAdjustmentFactor
  // A factor this close to 1 leaves the count as it is: rounding noise is no density change.
  if (flags.has('density') && Math.abs(factor - 1) > 1e-8) {
    const desired = Math.round((input.snapshot ?? cells).inside(brush).length * factor)
    if (factor > 1) added = addForBrush(input, desired)
    else thinned = removeForBrush(input, desired)
  }
  for (const { ref, instance } of cells.inside(brush)) {
    const id = idOf(instance)
    if (done.has(id)) continue
    const base = groundOf(instance)
    const traced = ground.trace(base.x, base.z, filters)
    const hit = traced && averagedHit(type, base.x, base.z, traced, ground, filters, random)
    if (hit) {
      const refused =
        (flags.has('height') && !heightFits(type, hit.y)) ||
        (flags.has('groundSlope') && !slopeFits(type, hit.normal)) ||
        (flags.has('landscapeLayers') &&
          layerWeightFits(type, base.x, base.z, ground, random) === null) ||
        (flags.has('radius') &&
          type.painting.radius > 0 &&
          kept.some(
            other => Math.hypot(other.x - base.x, other.z - base.z) < type.painting.radius,
          )) ||
        (flags.has('collisionWithWorld') && !worldAllows(type, instance, ground, filters))
      if (refused) {
        gone.push(ref)
        continue
      }
    } else if (flags.has('collisionWithWorld')) {
      // The ±16 cm trace under the instance found nothing: it goes.
      gone.push(ref)
      continue
    }
    kept.push(base)
    const next = reapplied(type, instance, hit, flags, random)
    cells.replace(ref, next)
    done.add(idOf(next))
    changed += 1
  }
  cells.remove(gone)
  return { changed, removed: gone.length + thinned, added }
}

/** Where an instance meets the ground: its position less the offset it was lifted by. */
function groundOf(instance: FoliageInstance): V3 {
  const up = upOf({ x: instance.rx, y: instance.ry, z: instance.rz })
  const lift = instance.offset * instance.sy
  return { x: instance.x - up.x * lift, y: instance.y - up.y * lift, z: instance.z - up.z * lift }
}

function reapplied(
  type: FoliageType,
  instance: FoliageInstance,
  hit: GroundHit | null,
  flags: ReadonlySet<ReapplyFlag>,
  random: Random,
): FoliageInstance {
  const euler = { x: instance.rx, y: instance.ry, z: instance.rz }
  const scale = flags.has('scale')
    ? randomScale(type.painting, random)
    : { sx: instance.sx, sy: instance.sy, sz: instance.sz }
  const offset = flags.has('zOffset')
    ? interpolate(type.placement.zOffset, random())
    : instance.offset
  let rotation = fromEuler(euler)
  if (flags.has('alignToNormal') || flags.has('randomYaw') || flags.has('randomPitch')) {
    const yaw = flags.has('randomYaw')
      ? type.placement.randomYaw
        ? random() * Math.PI * 2
        : 0
      : yawOf(euler)
    const pitch = flags.has('randomPitch') ? random() * type.placement.randomPitchAngle * DEG : 0
    const own = multiply(aroundY(yaw), aroundX(pitch))
    const align = flags.has('alignToNormal')
      ? type.placement.alignToNormal && hit
        ? alignedTo(hit.normal, type.placement.alignMaxAngle)
        : null
      : alignedTo(upOf(euler), 0)
    rotation = align ? multiply(align, own) : own
  }
  const base = groundOf(instance)
  const y = hit && (flags.has('zOffset') || flags.has('alignToNormal')) ? hit.y : base.y
  return {
    ...posed(rotation, { ...base, y }, offset * scale.sy),
    ...scale,
    offset,
    tag: instance.tag,
  }
}

/** Single Instance: one instance at the point, if the rules and the Radius allow. */
export function placeSingle(input: {
  type: FoliageType
  cells: CellEdit
  x: number
  z: number
  filters: FoliageFilters
  ground: FoliageGround
  random: Random
}): boolean {
  return tryPlace(input, input.x, input.z)
}

/**
 * The Fill tool on a terrain (`ApplyPaintBucket_Add`): the type's density times the Paint Density
 * over the whole area, through the same rules as a brush.
 */
export function fillArea(input: {
  type: FoliageType
  cells: CellEdit
  area: Area
  paintDensity: number
  filters: FoliageFilters
  ground: FoliageGround
  random: Random
}): number {
  const { type, area, paintDensity, random } = input
  const width = area.maxX - area.minX
  const depth = area.maxZ - area.minZ
  const count = Math.round((width * depth * type.painting.density * paintDensity) / 100)
  let added = 0
  for (let at = 0; at < count; at++) {
    const x = area.minX + random() * width
    const z = area.minZ + random() * depth
    if (tryPlace(input, x, z)) added += 1
  }
  return added
}

/**
 * The Fill tool on a box or plane actor (`ApplyPaintBucket_Add`): every face the type's slope
 * range allows takes its area × the type's density × the Paint Density, at random points of it,
 * each instance standing along the face's normal through the height, Radius and world collision
 * rules. A mesh holds no paint layer, so the landscape layers are not read.
 */
export function fillTriangles(input: {
  type: FoliageType
  cells: CellEdit
  triangles: readonly ActorTriangle[]
  paintDensity: number
  filters: FoliageFilters
  ground: FoliageGround
  random: Random
}): number {
  const { type, triangles, paintDensity, random } = input
  const pending: V3[] = []
  let added = 0
  for (const triangle of triangles) {
    if (!slopeFits(type, triangle.normal)) continue
    const count = countFor((triangle.area * type.painting.density * paintDensity) / 100, random)
    for (let at = 0; at < count; at++) {
      const point = pointOnTriangle(triangle, random)
      if (!heightFits(type, point.y) || !spaced(input, point.x, point.z, pending)) continue
      pending.push(point)
      const hit: GroundHit = { y: point.y, normal: triangle.normal, surface: 'staticMesh' }
      if (placeOn(input, point.x, point.z, hit)) added += 1
    }
  }
  return added
}

/** A point drawn uniformly over the triangle, so the paint bucket fills big faces as densely. */
function pointOnTriangle({ a, b, c }: ActorTriangle, random: Random): V3 {
  const r = Math.sqrt(random())
  const s = random()
  const wa = 1 - r
  const wb = r * (1 - s)
  const wc = r * s
  return {
    x: a.x * wa + b.x * wb + c.x * wc,
    y: a.y * wa + b.y * wb + c.y * wc,
    z: a.z * wa + b.z * wb + c.z * wc,
  }
}

/**
 * Shift with Fill on an actor (`ApplyPaintBucket_Remove`): the instances whose foot lies on it go.
 */
export function clearOn(cells: CellEdit, holds: (point: V3) => boolean): number {
  const gone = cells
    .all()
    .filter(({ instance }) => holds(groundOf(instance)))
    .map(({ ref }) => ref)
  cells.remove(gone)
  return gone.length
}

/** Shift with Fill: every instance standing on the area goes. */
export function clearArea(cells: CellEdit, area: Area): number {
  const gone = cells
    .all()
    .flatMap(({ ref, instance }) => (inArea(area, instance.x, instance.z) ? [ref] : []))
  cells.remove(gone)
  return gone.length
}

/**
 * The invalid instances: those no surface holds any more — more than the off-ground threshold
 * above the ground under them, or over none.
 */
export function invalidRefs(
  cells: CellEdit,
  ground: FoliageGround,
  filters: FoliageFilters,
): InstanceRef[] {
  const out: InstanceRef[] = []
  for (const { ref, instance } of cells.all()) {
    const base = groundOf(instance)
    const hit = ground.trace(base.x, base.z, filters)
    if (!hit || Math.abs(hit.y - base.y) > OFF_GROUND_THRESHOLD) out.push(ref)
  }
  return out
}

/** The instance nearest the point within `reach` metres, as a click picks it. */
export function nearestRef(
  cells: CellEdit,
  x: number,
  z: number,
  reach: number,
): InstanceRef | null {
  let best: { ref: InstanceRef; distance: number } | null = null
  for (const { ref, instance } of cells.inside({ x, z, radius: reach })) {
    const distance = Math.hypot(instance.x - x, instance.z - z)
    if (!best || distance < best.distance) best = { ref, distance }
  }
  return best?.ref ?? null
}

/**
 * The gizmo's move on the selection, without the gizmo: an offset, a turn about each instance's
 * own up, a scale factor. Returns the refs where the moved instances now are.
 */
export function transformRefs(
  cells: CellEdit,
  refs: readonly InstanceRef[],
  change: { offset?: V3; yaw?: number; scale?: number },
): InstanceRef[] {
  const moved: InstanceRef[] = []
  // Read first, all of them: a move out of a cell spends that cell's later refs otherwise.
  for (const { ref, instance } of liveRefs(cells, refs)) {
    const euler = { x: instance.rx, y: instance.ry, z: instance.rz }
    const turned = change.yaw
      ? toEuler(
          multiply(alignedTo(upOf(euler), 0), multiply(aroundY(change.yaw * DEG), unalign(euler))),
        )
      : euler
    const factor = change.scale ?? 1
    const next: FoliageInstance = {
      ...instance,
      x: instance.x + (change.offset?.x ?? 0),
      y: instance.y + (change.offset?.y ?? 0),
      z: instance.z + (change.offset?.z ?? 0),
      rx: turned.x,
      ry: turned.y,
      rz: turned.z,
      sx: instance.sx * factor,
      sy: instance.sy * factor,
      sz: instance.sz * factor,
    }
    moved.push(cells.replace(ref, next))
  }
  return moved
}

/** The instance's rotation with its tilt taken off: what remains turns about its own up. */
function unalign(euler: V3) {
  const align = alignedTo(upOf(euler), 0)
  // The inverse of a rotation is its transpose.
  const back: Mat3 = [
    align[0],
    align[3],
    align[6],
    align[1],
    align[4],
    align[7],
    align[2],
    align[5],
    align[8],
  ]
  return multiply(back, fromEuler(euler))
}

/** Snap to ground: down onto the surface under each, re-aligned, offset kept. */
export function snapRefs(
  type: FoliageType,
  cells: CellEdit,
  refs: readonly InstanceRef[],
  ground: FoliageGround,
  filters: FoliageFilters,
): InstanceRef[] {
  return liveRefs(cells, refs).map(({ ref, instance }) => {
    const hit = ground.trace(instance.x, instance.z, filters)
    if (!hit) return ref
    const euler = { x: instance.rx, y: instance.ry, z: instance.rz }
    const rotation = type.placement.alignToNormal
      ? multiply(alignedTo(hit.normal, type.placement.alignMaxAngle), unalign(euler))
      : fromEuler(euler)
    const foot = { x: instance.x, y: hit.y, z: instance.z }
    return cells.replace(ref, {
      ...instance,
      ...posed(rotation, foot, instance.offset * instance.sy),
    })
  })
}

/** What a gizmo drag does to the selection: around a pivot, a move, a turn and a scale. */
export type InstanceMove = { pivot: V3; offset: V3; rotation: Mat3; scale: V3 }

/**
 * One instance carried by the gizmo from where the drag found it:
 * its place turned and scaled about the pivot then moved, its rotation turned, its scale
 * multiplied. Always from the drag's start, so a long drag gathers no rounding.
 */
export function posedInstance(from: FoliageInstance, move: InstanceMove): FoliageInstance {
  const { pivot, offset, rotation, scale } = move
  const around = apply(rotation, {
    x: (from.x - pivot.x) * scale.x,
    y: (from.y - pivot.y) * scale.y,
    z: (from.z - pivot.z) * scale.z,
  })
  const turned = toEuler(multiply(rotation, fromEuler({ x: from.rx, y: from.ry, z: from.rz })))
  return {
    ...from,
    x: pivot.x + offset.x + around.x,
    y: pivot.y + offset.y + around.y,
    z: pivot.z + offset.z + around.z,
    rx: turned.x,
    ry: turned.y,
    rz: turned.z,
    sx: from.sx * scale.x,
    sy: from.sy * scale.y,
    sz: from.sz * scale.z,
  }
}

/**
 * Collision with world: the ground must hold the instance's foot all round — four traces at the
 * edge of its box land near its base, no overhanging ledge — and its box, scaled by the Collision
 * Scale and lifted off the ground it stands on, must not sink into a scene mesh.
 */
export function worldAllows(
  type: FoliageType,
  instance: FoliageInstance,
  ground: FoliageGround,
  filters: FoliageFilters,
): boolean {
  const { collisionWithWorld, collisionScale } = type.placement
  if (!collisionWithWorld) return true
  const box = modelBoxOf(type.mesh)
  const base = groundOf(instance)
  // The type's X and Y are across, Z up: the editor's x, z and y.
  const size = {
    x: instance.sx * collisionScale.x,
    y: instance.sy * collisionScale.z,
    z: instance.sz * collisionScale.y,
  }
  const reach =
    Math.min(box.max.x - box.min.x, box.max.z - box.min.z) *
    0.5 *
    Math.max(instance.sx, instance.sz)
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] satisfies [number, number][]) {
    const hit = ground.trace(base.x + dx * reach, base.z + dz * reach, filters)
    if (!hit || Math.abs(hit.y - base.y) > Math.max(reach, 0.05)) return false
  }
  if (!ground.blocked) return true
  const rotation = fromEuler({ x: instance.rx, y: instance.ry, z: instance.rz })
  const world: WorldBox = boxAround(box, rotation, size, instance)
  // Lifted off its own ground, so what the instance stands on is left out.
  world.min.y = Math.max(world.min.y, base.y + (world.max.y - world.min.y) * 0.05)
  return !ground.blocked(world)
}
