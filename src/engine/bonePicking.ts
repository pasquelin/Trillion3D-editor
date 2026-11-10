import { clamp } from '@shared/numeric'
import type { Point } from './marqueeSelection'

/**
 * A bone picked by the screen rather than by a ray, as AI Desktop Studio picks one
 * (`bonePicking.ts`): a bone carries no geometry — what the view draws of it are guides, which no
 * ray meets —, and the bones cross every mesh they drive. Each stretch of the skeleton is its
 * segment on the screen, from a bone's joint to its child's, and the nearest to the click within
 * reach is the one taken: clicked anywhere along it, not only at its ends.
 */

/** How near the click must fall, in CSS pixels: a rig's bones crowd, less is a miss. */
const BONE_REACH = 16

/** A stretch as the pane sees it: its bone's joint and its child's, the joint alone at a leaf or
 *  where the child is hidden or behind the eye. */
export type BoneOnScreen = { id: string; head: Point; tail: Point | null }

/** How far `at` falls from the segment `head`–`tail`. */
function distanceTo(at: Point, head: Point, tail: Point): number {
  const span = { x: tail.x - head.x, y: tail.y - head.y }
  const length = span.x * span.x + span.y * span.y
  const along =
    length <= 0 ? 0 : clamp(((at.x - head.x) * span.x + (at.y - head.y) * span.y) / length, 0, 1)
  return Math.hypot(head.x + span.x * along - at.x, head.y + span.y * along - at.y)
}

/** The bone whose stretch falls nearest the click within `reach`, or none. */
export function boneAt(
  stretches: readonly BoneOnScreen[],
  at: Point,
  reach = BONE_REACH,
): string | null {
  let best: string | null = null
  let nearest = reach
  for (const { id, head, tail } of stretches) {
    const distance = distanceTo(at, head, tail ?? head)
    if (distance > nearest) continue
    best = id
    nearest = distance
  }
  return best
}
