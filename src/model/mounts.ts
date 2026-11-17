import { craneMount } from './cameraCrane'
import { railMount } from './cameraRail'
import { IDENTITY } from './factory'
import type { Actor, Transform } from './level'
import type { RigSetting } from './sequence'
import { socketOf } from './avatarParts'
import { composedTransform } from './transforms'

/**
 * Where an actor hangs what it holds — a rig's mount, as the reference editor's camera rigs carry
 * their camera —, in its own frame: an arm camera at its socket (`socketOf`), a camera rail where
 * its mount stands along it (`railMount`), a camera crane under its arm's end (`craneMount`); null
 * for any other actor, whose children hang at its origin. The one place that says it: the objects
 * of a level hang their children on a node there (`runtime/mounts.ts`), and every place that folds
 * a child into its parent reads it (`hungTransform`).
 */
export function mountOf(actor: Actor | undefined): Transform | null {
  switch (actor?.kind) {
    case 'armCamera': {
      const socket = socketOf(actor)
      return socket && { ...IDENTITY, position: socket }
    }
    case 'cameraRail':
      return railMount(actor)
    case 'cameraCrane':
      return craneMount(actor)
    default:
      return null
  }
}

/**
 * What `actor` holds of the rig setting a sequence keys by its track of that name: a camera rail's
 * mount position, a crane's arm; undefined for an actor without it.
 */
export function rigSettingOf(actor: Actor, setting: RigSetting): number | undefined {
  if (actor.kind === 'cameraRail' && setting === 'mountPosition') return actor.mountPosition
  if (actor.kind === 'cameraCrane' && setting !== 'mountPosition') return actor[setting]
  return undefined
}

/**
 * A child's transform in its parent's frame as it hangs there: on the parent's mount, at the
 * origin of anything else. What every place that folds a child into its parent reads.
 */
export function hungTransform(parent: Actor | undefined, transform: Transform): Transform {
  const mount = mountOf(parent)
  if (!mount) return transform
  const [rx, ry, rz] = mount.rotation
  if (rx !== 0 || ry !== 0 || rz !== 0) return composedTransform(mount, transform)
  // A mount that does not turn only moves what hangs on it: the numbers kept exact, which
  // `composedTransform` rounds.
  const [x, y, z] = mount.position
  const [px, py, pz] = transform.position
  return { ...transform, position: [px + x, py + y, pz + z] }
}
