import {
  fingerRole,
  HUMANOID_FINGERS,
  HUMANOID_SIDES,
  type HumanoidRole,
} from '@shared/domain/humanoid'
import { distance, positionOf, type Mat } from './quat'
import { restWorldOf, type MotionBone } from './motion'
import {
  boneWith,
  limbRole,
  rolesOf,
  type RetargetChain,
  type RetargetProfile,
} from './retargetProfile'

/**
 * Retarget chains, where AI Desktop Studio pairs bone to bone only: a spine of five bones plays a
 * spine of three, each target bone reading the source chain at the same fraction of its length,
 * the turn there interpolated between the two source bones around it. A chain of as many bones as its source is
 * read bone for bone, which is what the roles already pair.
 */

/** The humanoid chains, the head, clavicles and pelvis left to the roles (one bone each). */
export const CHAIN_NAMES: readonly string[] = [
  'Spine',
  'Neck',
  ...HUMANOID_SIDES.flatMap(side => [`${side}Arm`, `${side}Leg`]),
  ...HUMANOID_SIDES.flatMap(side => HUMANOID_FINGERS.map(finger => `${side}${finger}`)),
]

/** Where a target bone reads its turn: between two source bones, `k` of the way to the second. */
export type ChainRead = { a: number; b: number; k: number }

type Roles = Record<string, HumanoidRole>

/** The parent of `name`, by name: where a chain stops short of the bone after it. */
const parentName = (bones: readonly MotionBone[], name: string | undefined) => {
  const bone = bones.find(one => one.name === name)
  return bone ? bones[bone.parent]?.name : undefined
}

function spelled(start: string | undefined, end: string | undefined): RetargetChain | null {
  return start && end ? { start, end } : null
}

/**
 * The chains a skeleton's roles spell: the spine up to
 * the bone under the neck — the bones no role names included —, the neck up to the bone under the
 * head, each arm from the upper arm to the hand, each leg to the toes, each finger.
 */
export function defaultChainsOf(bones: readonly MotionBone[], roles: Roles) {
  const chains: Record<string, RetargetChain | null> = {}
  const neck = boneWith(roles, 'Neck')
  const head = boneWith(roles, 'Head')
  const spine = boneWith(roles, 'Spine')
  chains.Spine = spelled(
    spine,
    (neck && parentName(bones, neck)) || boneWith(roles, 'UpperChest', 'Chest', 'Spine'),
  )
  chains.Neck = spelled(neck, (head && parentName(bones, head)) || neck)
  for (const side of HUMANOID_SIDES) {
    chains[`${side}Arm`] = spelled(
      boneWith(roles, limbRole(side, 'UpperArm')),
      boneWith(roles, limbRole(side, 'Hand'), limbRole(side, 'LowerArm')),
    )
    chains[`${side}Leg`] = spelled(
      boneWith(roles, limbRole(side, 'UpperLeg')),
      boneWith(roles, limbRole(side, 'Toes'), limbRole(side, 'Foot'), limbRole(side, 'LowerLeg')),
    )
    for (const name of HUMANOID_FINGERS)
      chains[`${side}${name}`] = spelled(
        boneWith(roles, fingerRole(side, name, 1), fingerRole(side, name, 2)),
        boneWith(
          roles,
          fingerRole(side, name, 3),
          fingerRole(side, name, 2),
          fingerRole(side, name, 1),
        ),
      )
  }
  return chains
}

/** The bones from `start` down to `end`, by index; null when `end` is not under `start`. */
export function chainPath(bones: readonly MotionBone[], chain: RetargetChain): number[] | null {
  const start = bones.findIndex(bone => bone.name === chain.start)
  let at = bones.findIndex(bone => bone.name === chain.end)
  if (start < 0 || at < 0) return null
  const path: number[] = []
  while (at >= 0) {
    path.push(at)
    if (at === start) return path.reverse()
    at = bones[at]?.parent ?? -1
  }
  return null
}

/** A skeleton's chains: those its roles spell, under the ones its profile sets by hand. */
export function chainsOf(
  bones: readonly MotionBone[],
  profile?: RetargetProfile,
): Record<string, RetargetChain | null> {
  return { ...defaultChainsOf(bones, rolesOf(bones, profile)), ...profile?.chains }
}

/** The chains whose bones are found, each as its path. */
function pathsOf(bones: readonly MotionBone[], profile?: RetargetProfile) {
  const paths = new Map<string, number[]>()
  for (const [name, chain] of Object.entries(chainsOf(bones, profile))) {
    const path = chain && chainPath(bones, chain)
    if (path) paths.set(name, path)
  }
  return paths
}

/** Each bone's fraction of the chain's length at rest; a lone bone stands at its end. */
function paramsOf(path: readonly number[], matrix: readonly Mat[]): number[] {
  if (path.length === 1) return [1]
  const along = [0]
  for (let at = 1; at < path.length; at++) {
    const [a, b] = [
      positionOf(matrix[path[at - 1] ?? 0] ?? []),
      positionOf(matrix[path[at] ?? 0] ?? []),
    ]
    along.push((along[at - 1] ?? 0) + distance(a, b))
  }
  const total = along.at(-1) ?? 0
  // Bones all in one place: their order is the only length the chain has.
  return total > 1e-9 ? along.map(one => one / total) : path.map((_, at) => at / (path.length - 1))
}

/** The two source bones around `param`, and how far between them. */
function readAt(path: readonly number[], params: readonly number[], param: number): ChainRead {
  const first = path[0] ?? 0
  if (path.length === 1 || param <= (params[0] ?? 0)) return { a: first, b: first, k: 0 }
  for (let at = 1; at < path.length; at++) {
    const [from, to] = [params[at - 1] ?? 0, params[at] ?? 1]
    if (param > to) continue
    const k = to > from ? (param - from) / (to - from) : 0
    const [a, b] = [path[at - 1] ?? first, path[at] ?? first]
    // On a source bone: that bone alone, as One to One reads it.
    if (k < 1e-6) return { a, b: a, k: 0 }
    return k > 1 - 1e-6 ? { a: b, b, k: 0 } : { a, b, k }
  }
  const last = path.at(-1) ?? first
  return { a: last, b: last, k: 0 }
}

/**
 * What each target bone of a mapped chain reads, and the bones of a chain mapped to nothing — they
 * hold their reference pose. Both skeletons as the transfer measures them (their aligned rests).
 */
export function chainReads(
  target: readonly MotionBone[],
  source: readonly MotionBone[],
  profiles: { target?: RetargetProfile; source?: RetargetProfile },
): { reads: Map<number, ChainRead>; held: Set<number> } {
  const reads = new Map<number, ChainRead>()
  const held = new Set<number>()
  const targetPaths = pathsOf(target, profiles.target)
  const sourcePaths = pathsOf(source, profiles.source)
  const targetRest = restWorldOf(target).matrix
  const sourceRest = restWorldOf(source).matrix
  for (const [name, path] of targetPaths) {
    const mapped = profiles.target?.chainSources?.[name]
    if (mapped === null) {
      for (const at of path) held.add(at)
      continue
    }
    const from = sourcePaths.get(mapped ?? name)
    if (!from) continue
    if (from.length === path.length) {
      path.forEach((at, index) => reads.set(at, { a: from[index] ?? 0, b: from[index] ?? 0, k: 0 }))
      continue
    }
    const fromParams = paramsOf(from, sourceRest)
    const params = paramsOf(path, targetRest)
    path.forEach((at, index) => reads.set(at, readAt(from, fromParams, params[index] ?? 1)))
  }
  return { reads, held }
}
