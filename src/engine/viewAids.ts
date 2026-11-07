import type { GuideHandle, World } from 'trillion3d'
import { cachedToken } from '@/engines/core/palette'
import type { Sky } from '@/model/level'
import type { V3 } from '@shared/vec3'

/** The accent the viewport's guides are drawn in: the theme's, once its tokens are read. */
export const accentInk = (): string => cachedToken('--color-accent') || '#346ef2'

/** The accent's pale tint (an inner ring, a preview), and the orange of what is picked. */
export const GUIDE_COLOR = { soft: '#9db8f8', picked: '#f2a134' }

/** The ground's axes, as the viewport draws them and the preview stages after it: X red, Z blue. */
export const AXIS_COLOR = { x: '#e03131', z: '#1971c2' }

export type GuideSet = {
  /** Draws what `build` lays down in place of what was drawn, unless `key` is drawn already. */
  draw(key: string, build: () => GuideHandle[]): void
  /** Kept for what is drawn later too: a redraw while hidden stays hidden. */
  setVisible(visible: boolean): void
  dispose(): void
}

/** A world's guides for one aid, redrawn only when what they show changed. */
export function createGuideSet(world: World): GuideSet {
  let drawn: GuideHandle[] = []
  let key: string | null = null
  let shown = true
  const clear = () => {
    for (const handle of drawn) handle.remove()
    const removed = drawn.length > 0
    drawn = []
    return removed
  }
  return {
    draw(next, build) {
      if (next === key) return
      key = next
      clear()
      drawn = build()
      for (const handle of drawn) handle.setVisible(shown)
      world.invalidate()
    },
    setVisible(visible) {
      shown = visible
      for (const handle of drawn) handle.setVisible(visible)
    },
    dispose() {
      key = null
      if (clear()) world.invalidate()
    },
  }
}

const ACROSS_X: V3 = { x: 1, y: 0, z: 0 }
const ACROSS_Z: V3 = { x: 0, y: 0, z: 1 }

/**
 * An arc of `radius` round `centre`, in the plane of the axes `u` and `v`, from the angle `from`
 * to `to` (a full turn by default): `around` segments to a full turn, four at least, two ends each.
 */
export function arcSegments(
  centre: V3,
  u: V3,
  v: V3,
  radius: number,
  around: number,
  from = 0,
  to = Math.PI * 2,
): number[] {
  const positions: number[] = []
  const steps = Math.max(4, Math.round((around * (to - from)) / (Math.PI * 2)))
  const push = (step: number) => {
    const angle = from + ((to - from) * step) / steps
    const [c, s] = [Math.cos(angle) * radius, Math.sin(angle) * radius]
    positions.push(
      centre.x + u.x * c + v.x * s,
      centre.y + u.y * c + v.y * s,
      centre.z + u.z * c + v.z * s,
    )
  }
  for (let step = 0; step < steps; step++) {
    push(step)
    push(step + 1)
  }
  return positions
}

/**
 * A level circle of `radius` round `centre`, as `segments` segments, two ends each: at the
 * centre's height, or laid on what `heightAt` answers under each point.
 */
export function ringSegments(
  centre: V3,
  radius: number,
  segments: number,
  heightAt?: (x: number, z: number) => number,
): number[] {
  const positions = arcSegments(centre, ACROSS_X, ACROSS_Z, radius, segments)
  if (heightAt)
    for (let at = 0; at < positions.length; at += 3)
      positions[at + 1] = heightAt(positions[at] ?? 0, positions[at + 2] ?? 0)
  return positions
}

/**
 * A polyline on the ground as segments, two ends each: each side of `corners` cut into
 * `stepsOf(its length)` steps, every point at what `heightAt` answers under it — a line sampled at
 * its corners alone would dip under the ground between them.
 */
export function pathSegments(
  corners: readonly (readonly [number, number])[],
  heightAt: (x: number, z: number) => number,
  stepsOf: (length: number) => number,
): number[] {
  const positions: number[] = []
  for (let side = 0; side + 1 < corners.length; side++) {
    const [ax, az] = corners[side] ?? [0, 0]
    const [bx, bz] = corners[side + 1] ?? [0, 0]
    const steps = Math.max(1, stepsOf(Math.hypot(bx - ax, bz - az)))
    for (let step = 0; step < steps; step++)
      for (const t of [step / steps, (step + 1) / steps]) {
        const x = ax + (bx - ax) * t
        const z = az + (bz - az) * t
        positions.push(x, heightAt(x, z), z)
      }
  }
  return positions
}

/** The twelve edges of a box, two ends each, as `world.guides.lines` takes them. */
export function boxEdges(min: V3, max: V3): number[] {
  const corner = (i: number): [number, number, number] => [
    i & 1 ? max.x : min.x,
    i & 2 ? max.y : min.y,
    i & 4 ? max.z : min.z,
  ]
  // Each pair differs by one axis bit: 4 edges along x, 4 along y, 4 along z.
  const pairs = [0, 1, 2, 3, 4, 5, 6, 7].flatMap(i =>
    [1, 2, 4].flatMap(bit => (i & bit ? [] : [[i, i | bit]])),
  )
  return pairs.flatMap(([from = 0, to = 0]) => [...corner(from), ...corner(to)])
}

/**
 * The sky with its height fog off, every other part as the level has it — the Fog show flag, on
 * the editor's view alone. A level without a sky has no fog to take away.
 */
export function skyWithoutFog(sky: Sky): Sky {
  if (sky === false) return false
  if (sky === true) return { heightFog: false }
  return { ...sky, heightFog: false }
}
