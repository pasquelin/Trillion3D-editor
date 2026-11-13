import { z } from 'zod'
import { isFingerRole, type HumanoidRole } from '@shared/domain/humanoid'
import { RootMotion } from '@shared/domain/sceneModel'
import {
  parentsFirst,
  poseAt,
  restWorldOf,
  worldOf,
  type MotionBone,
  type MotionClip,
  type MotionTrack,
} from './motion'
import {
  compose,
  distance,
  IDENTITY_TURN,
  invertAffine,
  ONE,
  positionOf,
  qinv,
  qmul,
  qnorm,
  qslerp,
  transformPoint,
  ZERO,
  type Quat,
  type Vec,
} from './quat'
import { chainReads, type ChainRead } from './retargetChains'
import { alignedBonesOf, boneWith, rolesOf, type RetargetProfile } from './retargetProfile'

/**
 * A clip of one skeleton played by another: AI Desktop Studio's retarget
 * (`engines/scene/retarget.ts`), on plain arrays instead of three.js. The bones are paired by name,
 * then by the humanoid role their names spell (`boneRoles.ts`: `mixamorig:LeftArm` and `L_UpperArm`
 * are one joint); each paired bone takes the source's world turn as a delta from its rest, laid on
 * the target's rest (`restSource⁻¹ · restTarget`); the hips travel scaled by the torsos' lengths.
 * Each side's profile (`retargetProfile.ts`) corrects its roles, leaves bones out and aligns the
 * rest the turns are measured from (ADS's reference pose); its chains read a spine of five bones
 * from one of three (`retargetChains.ts`). Pure, so the same transfer runs
 * in the editor, in the exported game and in a test.
 */

/** Each side's correction, found by its skeleton's signature (`profileOfBones`). */
export type RetargetProfiles = { source?: RetargetProfile; target?: RetargetProfile }

/** ADS's `RootMotion` for a transfer: the hips keep their travel, or stay over their start. No
 *  `auto`: a transfer has no path to make way for. */
export const RetargetRootMotion = RootMotion.exclude(['auto'])
export type RetargetRootMotion = z.infer<typeof RetargetRootMotion>

export type RetargetOptions = {
  rootMotion?: RetargetRootMotion
  /** How much longer the target's stride is than the source's; absent, the torsos' ratio. */
  scale?: number
  /** Frames a second the transfer samples the source at. */
  fps?: number
  profiles?: RetargetProfiles
}

/** ADS's `RetargetFit`: the roles both skeletons name, and those only one of them does. */
export type RetargetFit = {
  matched: HumanoidRole[]
  /** Named by the character and not by the animation: that joint will simply stay at rest. */
  missingInSource: HumanoidRole[]
  /** Named by the animation and not by the character: that much of the motion is dropped. */
  missingInTarget: HumanoidRole[]
}

const DEFAULT_FPS = 30

/** ADS's absolute tolerance, in metres and quaternion units: a rig measured in metres. */
const REST_TOLERANCE = 1e-5

/**
 * Which source joint each target joint reads, by name (ADS's `retargetPlanOf`): those that share a
 * name first, then each role the target names and the source does too; a bone either profile
 * leaves out is paired by its name no more.
 */
export function boneMapping(
  target: readonly MotionBone[],
  source: readonly MotionBone[],
  profiles: RetargetProfiles = {},
): Record<string, string> {
  const excluded = new Set([
    ...(profiles.target?.ignored ?? []),
    ...(profiles.source?.ignored ?? []),
  ])
  const sourceNames = new Set(source.map(bone => bone.name).filter(Boolean))
  const names: Record<string, string> = {}
  for (const bone of target)
    if (bone.name && sourceNames.has(bone.name) && !excluded.has(bone.name))
      names[bone.name] = bone.name
  const sourceByRole = new Map(
    Object.entries(rolesOf(source, profiles.source)).map(([name, role]) => [role, name]),
  )
  for (const [name, role] of Object.entries(rolesOf(target, profiles.target))) {
    const from = sourceByRole.get(role)
    if (from) names[name] = from
  }
  return names
}

export function fitOf(
  target: readonly MotionBone[],
  source: readonly MotionBone[],
  profiles: RetargetProfiles = {},
): RetargetFit {
  const targetRoles = new Set(Object.values(rolesOf(target, profiles.target)))
  const sourceRoles = new Set(Object.values(rolesOf(source, profiles.source)))
  return {
    matched: [...targetRoles].filter(role => sourceRoles.has(role)),
    missingInSource: [...targetRoles].filter(role => !sourceRoles.has(role)),
    missingInTarget: [...sourceRoles].filter(role => !targetRoles.has(role)),
  }
}

/** ADS's `bodyFitOf`: the two lists without the fingers, which a body-only rig drops by design. */
export function bodyFitOf(fit: RetargetFit): Omit<RetargetFit, 'matched'> {
  return {
    missingInSource: fit.missingInSource.filter(role => !isFingerRole(role)),
    missingInTarget: fit.missingInTarget.filter(role => !isFingerRole(role)),
  }
}

const near = (a: readonly number[], b: readonly number[]) =>
  a.every((value, at) => Math.abs(value - (b[at] ?? 0)) <= REST_TOLERANCE)

/**
 * Whether the clip plays as it is: every joint it moves stands in the target under the same name,
 * the same parent and the same rest — a motion saved for this very character.
 */
export function playsAsIs(
  target: readonly MotionBone[],
  source: readonly MotionBone[],
  clip: MotionClip,
): boolean {
  const byName = new Map(target.map(bone => [bone.name, bone]))
  const sourceByName = new Map(source.map(bone => [bone.name, bone]))
  return clip.tracks.every(track => {
    const to = byName.get(track.bone)
    const from = sourceByName.get(track.bone)
    if (!to || !from) return false
    const sameParent = (target[to.parent]?.name ?? '') === (source[from.parent]?.name ?? '')
    return sameParent && near(to.t, from.t) && near(to.q, from.q) && near(to.s, from.s)
  })
}

/** Hips to head, at rest: a length every rig carries whatever its origin and its rest turns. */
function torsoLength(bones: readonly MotionBone[], hips?: string, head?: string): number {
  const at = (name?: string) => bones.findIndex(bone => bone.name === name)
  const [from, to] = [at(hips), at(head)]
  if (from < 0 || to < 0) return 0
  const { matrix } = restWorldOf(bones)
  return distance(positionOf(matrix[from] ?? []), positionOf(matrix[to] ?? []))
}

/** Whether either profile changes what a bone of the same name, at the same rest, plays. */
const reshapes = (profiles: RetargetProfiles) =>
  [profiles.source, profiles.target].some(
    profile =>
      profile?.ignored?.length || profile?.restPose || profile?.chainSources || profile?.chains,
  )

/** The source clip as the target skeleton plays it, resampled at `fps`, named as the source. */
export function retargetClip(
  source: { bones: readonly MotionBone[]; clip: MotionClip },
  target: readonly MotionBone[],
  options: RetargetOptions = {},
): MotionClip {
  const { clip } = source
  const profiles = options.profiles ?? {}
  if (options.rootMotion !== 'inPlace' && options.scale === undefined && !reshapes(profiles))
    if (playsAsIs(target, source.bones, clip)) return clip

  // The turns are measured from each side's reference pose; the proportions stay each file's.
  const from = alignedBonesOf(source.bones, profiles.source)
  const aligned = alignedBonesOf(target, profiles.target)
  const names = boneMapping(target, source.bones, profiles)
  const sourceIndex = new Map(source.bones.map((bone, at) => [bone.name, at]))
  const chains = chainReads(aligned, from, profiles)
  const reads = new Map<number, ChainRead>()
  target.forEach((bone, at) => {
    const paired = sourceIndex.get(names[bone.name] ?? '')
    if (bone.name && paired !== undefined) reads.set(at, { a: paired, b: paired, k: 0 })
  })
  for (const [at, read] of chains.reads) reads.set(at, read)
  for (const at of chains.held) reads.delete(at)

  const targetRoles = rolesOf(target, profiles.target)
  const sourceRoles = rolesOf(source.bones, profiles.source)
  const hips = {
    at: target.findIndex(bone => bone.name === boneWith(targetRoles, 'Hips')),
    from: source.bones.findIndex(bone => bone.name === boneWith(sourceRoles, 'Hips')),
  }
  const fromTorso = torsoLength(
    source.bones,
    boneWith(sourceRoles, 'Hips'),
    boneWith(sourceRoles, 'Head'),
  )
  const toTorso = torsoLength(target, boneWith(targetRoles, 'Hips'), boneWith(targetRoles, 'Head'))
  // A rig with no head, or two bones in one place: reading it as a size would be worse than not.
  const scale = options.scale ?? (fromTorso > 0 && toTorso > 0 ? toTorso / fromTorso : 1)

  const targetAtRest = restWorldOf(target)
  const targetReference = restWorldOf(aligned)
  const sourceAtRest = restWorldOf(from)

  const fps = options.fps ?? DEFAULT_FPS
  const duration = Math.max(clip.duration, 0)
  const frames = Math.max(2, Math.round(duration * fps) + 1)
  const times = Array.from({ length: frames }, (_, at) => (duration * at) / (frames - 1))
  const order = parentsFirst(target)
  const written = [...reads.keys(), ...chains.held].sort((a, b) => a - b)
  const rotations: { at: number; values: number[] }[] = written.map(at => ({ at, values: [] }))
  const travel: number[] = []
  const hipParent = target[hips.at]?.parent ?? -1
  const toHipParent = invertAffine(
    hipParent < 0 ? compose(ZERO, IDENTITY_TURN, ONE) : (targetAtRest.matrix[hipParent] ?? []),
  )
  const sourceHipRest = positionOf(sourceAtRest.matrix[hips.from] ?? [])
  const targetHipRest = positionOf(targetAtRest.matrix[hips.at] ?? [])
  /** ADS's `heldInPlace`: the hips' first ground position, which their height moves over. */
  let ground: [number, number] | null = null

  for (const time of times) {
    const sourceNow = worldOf(from, poseAt(from, clip, time))
    const deltas = new Map<number, Quat>()
    /** The source bone's world turn now, as a delta from its reference pose. */
    const delta = (at: number) => {
      let found = deltas.get(at)
      if (!found) {
        found = qmul(
          sourceNow.turn[at] ?? IDENTITY_TURN,
          qinv(sourceAtRest.turn[at] ?? IDENTITY_TURN),
        )
        deltas.set(at, found)
      }
      return found
    }
    const turns: Quat[] = []
    const locals = new Map<number, Quat>()
    for (const at of order) {
      const up = target[at]?.parent ?? -1
      const above: Quat = up < 0 ? IDENTITY_TURN : (turns[up] ?? IDENTITY_TURN)
      const read = reads.get(at)
      if (chains.held.has(at)) {
        // A chain mapped to none holds the reference pose.
        const local = aligned[at]?.q ?? IDENTITY_TURN
        turns[at] = qnorm(qmul(above, local))
        locals.set(at, local)
        continue
      }
      if (!read) {
        turns[at] = qnorm(qmul(above, target[at]?.q ?? IDENTITY_TURN))
        continue
      }
      const turn = read.a === read.b ? delta(read.a) : qslerp(delta(read.a), delta(read.b), read.k)
      const world = qnorm(qmul(turn, targetReference.turn[at] ?? IDENTITY_TURN))
      turns[at] = world
      locals.set(at, qnorm(qmul(qinv(above), world)))
    }
    for (const rotation of rotations)
      rotation.values.push(...(locals.get(rotation.at) ?? IDENTITY_TURN))
    if (hips.at >= 0 && hips.from >= 0) {
      const moved = positionOf(sourceNow.matrix[hips.from] ?? [])
      const world: Vec = [
        targetHipRest[0] + (moved[0] - sourceHipRest[0]) * scale,
        targetHipRest[1] + (moved[1] - sourceHipRest[1]) * scale,
        targetHipRest[2] + (moved[2] - sourceHipRest[2]) * scale,
      ]
      // Held in the model's own frame, y up: a hip parent turned at rest (Mixamo's `Armature`,
      // a quarter about X) has another axis for the height in its own.
      if (options.rootMotion === 'inPlace') {
        ground ??= [world[0], world[2]]
        world[0] = ground[0]
        world[2] = ground[1]
      }
      travel.push(...transformPoint(toHipParent, world))
    }
  }
  const tracks: MotionTrack[] = rotations.map(({ at, values }) => ({
    bone: target[at]?.name ?? '',
    path: 'rotation',
    times,
    values,
    interpolation: 'linear',
  }))
  const hipName = target[hips.at]?.name
  if (hipName && travel.length)
    tracks.push({
      bone: hipName,
      path: 'translation',
      times,
      values: travel,
      interpolation: 'linear',
    })
  return {
    name: clip.name,
    duration,
    tracks,
    ...(clip.notifies ? { notifies: clip.notifies } : {}),
  }
}
