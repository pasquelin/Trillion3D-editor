import type { MaterialDesc, Shape, UvMode } from '@/model/level'
import { DEG } from '@shared/vec3'

/*
 * Where a material's maps lie on a surface: stretched over the shape, repeated at a fixed density,
 * or aligned on the world, then slid and turned.
 *
 * Repeating a map at a fixed density — one square of the checker per square metre, on a wall as
 * on a floor: AI Desktop Studio's `uvTiling.ts`, on the editor's shapes and the engine's geometry.
 * A count across the shape cannot do it: one number over UVs that run 0..1 whatever the face
 * measures gives a different square on every face.
 *
 * Which of the two ways a shape takes depends on what its own UVs mean: FLAT faces are recomputed
 * from position and normal, so the pattern CONTINUES across an edge rather than restarting at it;
 * a surface of REVOLUTION keeps its own UVs, scaled — projecting one would seam it down its side.
 *
 * Aligned on the world, every shape is projected from where its triangles stand in the world: two
 * neighbours read the same picture where they touch, and a scaled object takes more repeats, not
 * larger ones. A triangle takes one projection whole, on corners of its own: a corner shared
 * between two would smear the picture across the triangles where the axis changes. Hence a seam
 * there on a round shape, the price of a projection no shader blends.
 *
 * Applied to the GEOMETRY's UVs rather than to the textures: every map of the material then
 * repeats, slides and turns alike, and the actor's scale is not read (a stretched primitive wears
 * stretched squares). The slide and the turn too, though the engine has `Texture.transform`: it is
 * one texture's, where the slide is the actor's UVs — graph coordinates, a model saved without
 * `KHR_texture_transform`, one texture shared by actors slid differently (`ecarts-moteur.md`) —,
 * and the world-aligned modes need the geometry anyway.
 */

/** What a material says of where its maps go, every field read. */
export type UvPlacement = {
  mode: UvMode
  /** Repeats per metre, read by the modes that repeat. */
  tiles: number
  /** How far the picture slides, in repeats. */
  offsetU: number
  offsetV: number
  /** How far it turns about its middle, in degrees. */
  rotation: number
}

/**
 * A material's placement. Without a `uvMode`, as every scene before it: a density repeats, none
 * stretches. 0 counts as no density: an instance's parameter reads it for a parent that has none.
 */
export function uvPlacement(desc: MaterialDesc): UvPlacement {
  return {
    mode: desc.uvMode ?? (desc.tilesPerMetre ? 'repeat' : 'stretch'),
    tiles: desc.tilesPerMetre || 1,
    offsetU: desc.uvOffsetU ?? 0,
    offsetV: desc.uvOffsetV ?? 0,
    rotation: desc.uvRotation ?? 0,
  }
}

/** Whether a material says anything of where its maps go: one that does not leaves it to its wearer. */
export const placesItsMaps = (desc: MaterialDesc): boolean =>
  desc.uvMode !== undefined ||
  Boolean(desc.tilesPerMetre) ||
  desc.uvOffsetU !== undefined ||
  desc.uvOffsetV !== undefined ||
  desc.uvRotation !== undefined

/** A 4 × 4 pose, column-major, as an engine object's `matrixWorld.elements` holds it. */
type Pose = ArrayLike<number>

/** Standing at the world's middle, unscaled: a shape no pose has reached yet. */
const IDENTITY_POSE: Pose = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/** The part of an engine vertex list this reads and writes. */
type Attribute = {
  readonly count: number
  getX(i: number): number
  getY(i: number): number
  getZ(i: number): number
  setXY(i: number, x: number, y: number): unknown
  needsUpdate: boolean
}
type PlacedGeometry<G> = {
  getAttribute(name: string): Attribute | undefined
  /** The same triangles on corners of their own. */
  toNonIndexed(): G
  dispose(): void
}

/** Metres across, then metres down, that the native UVs of a surface of revolution cover. */
type UvSpan = { u: number; v: number }

const circumference = (radius: number) => 2 * Math.PI * radius

/** `null` for a shape of flat faces, which is projected instead. */
function spanOf(shape: Shape, size: (name: string, fallback: number) => number): UvSpan | null {
  switch (shape) {
    case 'box':
    case 'plane':
      return null
    case 'sphere':
      return { u: circumference(size('radius', 0.5)), v: Math.PI * size('radius', 0.5) }
    case 'cylinder':
      return {
        u: circumference(Math.max(size('radiusTop', 0.5), size('radiusBottom', 0.5))),
        v: size('height', 1),
      }
    case 'cone':
      return { u: circumference(size('radius', 0.5)), v: size('height', 1) }
    case 'torus':
      return { u: circumference(size('radius', 0.5)), v: circumference(size('tube', 0.2)) }
    case 'capsule':
      return {
        u: circumference(size('radius', 0.35)),
        v: size('length', 1) + Math.PI * size('radius', 0.35),
      }
  }
}

/**
 * `geometry` with its maps where `placement` says, `pose` where it stands in the world. The geometry
 * itself, written in place, but for the world's mode: a new one, on corners of its own.
 */
export function placeUvs<G extends PlacedGeometry<G>>(
  geometry: G,
  shape: Shape,
  size: (name: string, fallback: number) => number,
  placement: UvPlacement,
  pose: Pose = IDENTITY_POSE,
): G {
  const placed = placement.mode === 'world' ? ownCorners(geometry) : geometry
  const uv = placed.getAttribute('uv')
  if (!uv) return placed
  if (placement.mode === 'repeat') repeatUvs(placed, uv, shape, size, placement.tiles)
  if (placement.mode === 'world') projectOnWorld(placed, uv, placement.tiles, pose)
  turnAndSlide(uv, placement)
  return placed
}

function ownCorners<G extends PlacedGeometry<G>>(geometry: G): G {
  const own = geometry.toNonIndexed()
  if (own !== geometry) geometry.dispose()
  return own
}

function repeatUvs<G>(
  geometry: PlacedGeometry<G>,
  uv: Attribute,
  shape: Shape,
  size: (name: string, fallback: number) => number,
  tilesPerMetre: number,
): void {
  const span = spanOf(shape, size)
  if (span) scaleUvs(uv, span, tilesPerMetre)
  else projectUvs(geometry, uv, tilesPerMetre)
}

function scaleUvs(uv: Attribute, span: UvSpan, tilesPerMetre: number): void {
  for (let at = 0; at < uv.count; at += 1)
    uv.setXY(at, uv.getX(at) * span.u * tilesPerMetre, uv.getY(at) * span.v * tilesPerMetre)
  uv.needsUpdate = true
}

/**
 * The origin sits at the CENTRE of a tile, not on the corner of four. Primitives are built around
 * their own centre, so without the half a picture meant to fit once straddles the 0..1 seam and
 * shows its right half on the left.
 */
const centred = (along: number, tilesPerMetre: number) => along * tilesPerMetre + 0.5

function projectUvs<G>(geometry: PlacedGeometry<G>, uv: Attribute, tilesPerMetre: number): void {
  const position = geometry.getAttribute('position')
  const normal = geometry.getAttribute('normal')
  if (!position || !normal) return
  for (let at = 0; at < uv.count; at += 1) {
    const x = position.getX(at)
    const y = position.getY(at)
    const z = position.getZ(at)
    const towardsX = Math.abs(normal.getX(at))
    const towardsY = Math.abs(normal.getY(at))
    const towardsZ = Math.abs(normal.getZ(at))
    // The pair the normal does NOT dominate — a floor is read by x and z, a wall facing X by
    // z and y. Ties go to the later axis, which only ever happens on a 45° face.
    if (towardsY >= towardsX && towardsY >= towardsZ)
      uv.setXY(at, centred(x, tilesPerMetre), centred(z, tilesPerMetre))
    else if (towardsX >= towardsZ)
      uv.setXY(at, centred(z, tilesPerMetre), centred(y, tilesPerMetre))
    else uv.setXY(at, centred(x, tilesPerMetre), centred(y, tilesPerMetre))
  }
  uv.needsUpdate = true
}

/** A corner read through a pose. */
function posed(position: Attribute, at: number, pose: Pose): [number, number, number] {
  const [x, y, z] = [position.getX(at), position.getY(at), position.getZ(at)]
  const axis = (i: number) =>
    (pose[i] ?? 0) * x + (pose[i + 4] ?? 0) * y + (pose[i + 8] ?? 0) * z + (pose[i + 12] ?? 0)
  return [axis(0), axis(1), axis(2)]
}

/**
 * Each triangle read by the two world axes its own face does not look along, as `projectUvs` reads
 * a vertex: its normal comes from where its corners stand, so a turned object or a scaled one needs
 * no reasoning of its own.
 */
function projectOnWorld<G>(
  geometry: PlacedGeometry<G>,
  uv: Attribute,
  tilesPerMetre: number,
  pose: Pose,
): void {
  const position = geometry.getAttribute('position')
  if (!position) return
  for (let first = 0; first + 2 < position.count; first += 3) {
    const a = posed(position, first, pose)
    const b = posed(position, first + 1, pose)
    const c = posed(position, first + 2, pose)
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const towardsX = Math.abs(uy * vz - uz * vy)
    const towardsY = Math.abs(uz * vx - ux * vz)
    const towardsZ = Math.abs(ux * vy - uy * vx)
    const floor = towardsY >= towardsX && towardsY >= towardsZ
    const across = !floor && towardsX >= towardsZ ? 2 : 0
    const up = floor ? 2 : 1
    for (const [at, corner] of [a, b, c].entries())
      uv.setXY(
        first + at,
        centred(corner[across] ?? 0, tilesPerMetre),
        centred(corner[up] ?? 0, tilesPerMetre),
      )
  }
  uv.needsUpdate = true
}

/**
 * The slide and the turn, last: in repeats, so they mean the same in every mode. The turn about the
 * middle of a picture, its matrix the one the engine composes for `Texture.rotation`.
 */
function turnAndSlide(uv: Attribute, { offsetU, offsetV, rotation }: UvPlacement): void {
  if (offsetU === 0 && offsetV === 0 && rotation === 0) return
  const cos = Math.cos(rotation * DEG)
  const sin = Math.sin(rotation * DEG)
  for (let at = 0; at < uv.count; at += 1) {
    const u = uv.getX(at) - 0.5
    const v = uv.getY(at) - 0.5
    uv.setXY(at, cos * u + sin * v + 0.5 + offsetU, cos * v - sin * u + 0.5 + offsetV)
  }
  uv.needsUpdate = true
}
