import { boneRolesOf, type NamedBone } from '@/engines/scene/boneRoles'
import { DATA_FOLDER } from '@/model/project'
import type { HumanoidRole, HumanoidSide } from '@shared/domain/humanoid'
import {
  isSkeletonProfile,
  profileWithRole,
  skeletonSignatureOf,
  skeletonTopologySignatureOf,
  type SkeletonProfile,
} from '@shared/domain/skeletonProfile'
import { isRecord } from '@shared/guards'
import { quatOfEuler } from './euler'
import type { MotionBone } from './motion'

/**
 * What a project knows of the skeletons it retargets between — AI Desktop Studio's skeleton
 * profiles (`stores/skeletonProfiles.ts`, `engines/scene/retargetSignatures.ts`): a correction of
 * the roles its bone names spell, the bones left out, a rest pose aligned for the transfer, filed
 * under the skeleton's signature so every file of that rig is recognised as one. On top of ADS's,
 * retarget chains and the chain mapping between two skeletons (`retargetChains.ts`).
 *
 * ADS keeps them on the machine, per project: its game only ever plays motions already written for
 * the character. Here a model actor retargets library and project clips when it loads them, in
 * play and in the exported game, so they live in the project, in `PROFILES_FILE`, which the export
 * carries like any other file.
 */

/** A retarget chain: from a bone down to one under it, every bone between included. */
export type RetargetChain = { start: string; end: string }

export type RetargetProfile = SkeletonProfile & {
  /** The chains set by hand, by name; null takes one away. Absent: those its roles spell. */
  chains?: Readonly<Record<string, RetargetChain | null>>
  /**
   * The chain mapping: which of the animation's chains each of this skeleton's reads. Absent,
   * the one of its name; null, none — that chain then holds its reference pose.
   */
  chainSources?: Readonly<Record<string, string | null>>
}

/** Where a project keeps its profiles: the shape ADS persists for one project, by signature. */
export const PROFILES_FILE = `${DATA_FOLDER}/SkeletonProfiles.json`

const namedBonesOf = (bones: readonly MotionBone[]): NamedBone[] =>
  bones.flatMap(bone =>
    bone.name ? [{ name: bone.name, parent: bones[bone.parent]?.name || null }] : [],
  )

/** ADS's `motionProfile`: what a skeleton's names spell, under its topology's signature. */
export function detectedProfile(bones: readonly MotionBone[]): RetargetProfile {
  const named = namedBonesOf(bones)
  return { signature: skeletonTopologySignatureOf(named), roles: boneRolesOf(named) }
}

type Signatures = { topology?: string; names?: string }

/** Both signatures are digests, asked for several times a transfer for the same few skeletons. */
const signatures = new WeakMap<readonly MotionBone[], Signatures>()

function signaturesOf(bones: readonly MotionBone[]): Required<Signatures> {
  const held = signatures.get(bones) ?? {}
  held.topology ??= skeletonTopologySignatureOf(namedBonesOf(bones))
  held.names ??= skeletonSignatureOf(namedBonesOf(bones).map(bone => bone.name))
  signatures.set(bones, held)
  return { topology: held.topology, names: held.names }
}

/** A skeleton's signature: what its profile is filed under. */
export const signatureOf = (bones: readonly MotionBone[]): string => signaturesOf(bones).topology

/**
 * ADS's `profileOfBones`: what was recorded for a skeleton of exactly these bones, under either
 * identity it may wear — the name-only one is how ADS filed them before topology was part of it.
 */
export function profileOfBones(
  bones: readonly MotionBone[],
  known?: ReadonlyMap<string, RetargetProfile>,
): RetargetProfile | undefined {
  if (!known?.size) return undefined
  const { topology, names } = signaturesOf(bones)
  return known.get(topology) ?? known.get(names)
}

/**
 * ADS's `profileForView`: the saved correction when there is one, re-signed with the topology of
 * the skeleton just read, else what its names spell.
 */
export function profileForBones(
  bones: readonly MotionBone[],
  known?: ReadonlyMap<string, RetargetProfile>,
): RetargetProfile {
  const detected = detectedProfile(bones)
  const remembered = profileOfBones(bones, known)
  return remembered ? { ...remembered, signature: detected.signature } : detected
}

/**
 * ADS's `rolesOf`: what each bone means — what its name spells, corrected by its profile, laid one
 * bone at a time so giving a role to another takes it off whoever held it.
 */
export function rolesOf(
  bones: readonly MotionBone[],
  profile?: RetargetProfile,
): Record<string, HumanoidRole> {
  const found = boneRolesOf(namedBonesOf(bones))
  for (const name of profile?.ignored ?? []) delete found[name]
  if (!profile) return found
  let corrected: SkeletonProfile = { signature: profile.signature, roles: found }
  const names = new Set(bones.map(bone => bone.name))
  for (const [name, role] of Object.entries(profile.roles))
    if (names.has(name)) corrected = profileWithRole(corrected, name, role)
  return { ...corrected.roles }
}

/** The first bone `roles` gives one of `wanted`, tried in order. */
export function boneWith(
  roles: Readonly<Record<string, HumanoidRole>>,
  ...wanted: HumanoidRole[]
): string | undefined {
  for (const role of wanted) {
    const name = Object.keys(roles).find(bone => roles[bone] === role)
    if (name) return name
  }
  return undefined
}

export type Limb =
  'Shoulder' | 'UpperArm' | 'LowerArm' | 'Hand' | 'UpperLeg' | 'LowerLeg' | 'Foot' | 'Toes'

/** A limb bone's role on one side of the body. */
export const limbRole = (side: HumanoidSide, limb: Limb): HumanoidRole => `${side}${limb}`

/** ADS's `alignedBonesOf`: the rest a transfer is measured from, with the reference pose's turns. */
export function alignedBonesOf(
  bones: readonly MotionBone[],
  profile?: RetargetProfile,
): readonly MotionBone[] {
  const restPose = profile?.restPose
  if (!restPose) return bones
  return bones.map(bone => {
    const rest = restPose[bone.name]
    // Rotation only: a signature names a rig, and the proportions belong to each file of it.
    return rest ? { ...bone, q: quatOfEuler(rest.rotation) } : bone
  })
}

const isChain = (value: unknown): value is RetargetChain | null =>
  value === null ||
  (isRecord(value) &&
    typeof value.start === 'string' &&
    value.start !== '' &&
    typeof value.end === 'string' &&
    value.end !== '')

/** ADS's guard on a profile, and the chains on top of it. */
function isRetargetProfile(value: unknown): value is RetargetProfile {
  if (!isRecord(value) || !isSkeletonProfile(value)) return false
  // Read by name: ADS's guard narrows to its own profile, which has no chains.
  const chains: unknown = Reflect.get(value, 'chains')
  const chainSources: unknown = Reflect.get(value, 'chainSources')
  if (chains !== undefined && (!isRecord(chains) || !Object.values(chains).every(isChain)))
    return false
  return (
    chainSources === undefined ||
    (isRecord(chainSources) &&
      Object.values(chainSources).every(one => one === null || typeof one === 'string'))
  )
}

/**
 * The profiles a file holds, read back through the guard rather than trusted, as ADS reads its
 * own: a profile whose roles are not roles would be handed to the transfer as a mapping.
 */
export function profilesOf(value: unknown): Map<string, RetargetProfile> {
  const kept = new Map<string, RetargetProfile>()
  if (!isRecord(value)) return kept
  for (const [signature, profile] of Object.entries(value))
    if (isRetargetProfile(profile) && profile.signature === signature) kept.set(signature, profile)
  return kept
}
