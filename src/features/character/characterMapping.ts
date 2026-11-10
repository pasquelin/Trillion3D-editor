import { commandId } from '@/core/history'
import { sameValues } from '@/helpers/objects'
import { gltfName } from '@/runtime/gltfContainer'
import type { MotionBone } from '@/runtime/animation/motion'
import { alignedPose, transformOf } from '@/runtime/animation/retargetAlign'
import { chainsOf } from '@/runtime/animation/retargetChains'
import type { RetargetChain, RetargetProfile } from '@/runtime/animation/retargetProfile'
import { withoutKey } from '@shared/collections'
import { HUMANOID_ROLES, type HumanoidRole } from '@shared/domain/humanoid'
import { profileWithRole } from '@shared/domain/skeletonProfile'
import type { Vector3 } from '@shared/domain/transform'
import { DEG, TO_DEGREES } from '@shared/vec3'
import { characterViewOf, lookAt, mappingSide, patchView } from './characterDocs'
import { profileEdits, useSavedProfiles } from './profileEdits'
import { autoMapped, boneFor, type MappingSide } from './retargetMappingSide'

/**
 * The bone mapping of a model's Animation mode — AI Desktop Studio's `RetargetMapping` and
 * `RetargetAlignment` as edits an agent and the Details make alike, each one undoable step of the
 * mode's history (`profileEdits.ts`), the motion looked at shown again through it. Retarget chains
 * (`retargetChains.ts`) and its retarget pose's Auto Align on top.
 */

/** A side's skeleton, refused in words an agent can act on while it is not there. */
function sideBones(manifest: string, side: MappingSide): readonly MotionBone[] {
  const bones = characterViewOf(manifest).bones[side]
  if (bones) return bones
  throw new Error(
    side === 'source'
      ? 'No motion made for another skeleton is shown: show one first (character.preview)'
      : `The Animation mode of ${manifest} has not loaded its model yet`,
  )
}

const profileOn = (manifest: string, side: MappingSide) =>
  profileEdits.profileOf(manifest, sideBones(manifest, side))

/** The motion shown again through the corrections as they stand now. */
async function reshow(manifest: string): Promise<void> {
  const { source } = characterViewOf(manifest)
  if (source) await lookAt(manifest, source)
}

/** One step of the history with the profiles that changed; none when nothing did. */
async function commit(
  manifest: string,
  changed: { side: MappingSide; profile: RetargetProfile }[],
  label: string,
): Promise<boolean> {
  const moved = changed.filter(one => !sameValues(profileOn(manifest, one.side), one.profile))
  const ran =
    moved.length > 0 &&
    profileEdits.change(
      manifest,
      moved.map(one => one.profile),
      commandId(
        label,
        moved.map(one => one.side),
      ),
    )
  if (ran) await reshow(manifest)
  return ran
}

function hasBone(bones: readonly MotionBone[], name: string): void {
  if (!bones.some(bone => bone.name === name))
    throw new Error(`No bone ${name} in that skeleton (character.mapping lists them)`)
}

/** The Undo History's jump in a model's Animation mode: the motion follows the corrections. */
export function jumpCharacter(manifest: string, applied: number): boolean {
  const moved = profileEdits.jump(manifest, applied)
  if (moved) void reshow(manifest).catch(() => undefined)
  return moved
}

/** Undo and redo of the tab: the motion follows the corrections back. */
export async function stepBack(manifest: string, forward: boolean): Promise<boolean> {
  const moved = forward ? profileEdits.redo(manifest) : profileEdits.undo(manifest)
  if (moved) await reshow(manifest)
  return moved
}

/** ADS's `choose`: a role given to a bone on one side — the bone that held it loses it. */
export async function mapBone(
  manifest: string,
  side: MappingSide,
  role: HumanoidRole,
  bone: string,
): Promise<boolean> {
  const bones = sideBones(manifest, side)
  if (bone) hasBone(bones, bone)
  let next = profileOn(manifest, side)
  const previous = boneFor(next, role)
  if (previous) next = profileWithRole(next, previous, null)
  if (bone) next = profileWithRole(next, bone, role)
  // A role set by hand is one « Auto » must not take back.
  const { locked } = characterViewOf(manifest)
  if (!locked.includes(role)) patchView(manifest, { locked: [...locked, role] })
  return commit(manifest, [{ side, profile: next }], 'mapBone')
}

export function lockRole(manifest: string, role: HumanoidRole, locked: boolean): void {
  const held = characterViewOf(manifest).locked.filter(one => one !== role)
  patchView(manifest, { locked: locked ? [...held, role] : held })
}

/**
 * ADS's « Auto »: each role the names spell given back where nothing holds it, on both sides — a
 * locked role, one already taken and a bone already given one are left as they are.
 */
export async function autoMap(manifest: string): Promise<boolean> {
  const locked = new Set(characterViewOf(manifest).locked)
  const changed = (['source', 'target'] satisfies MappingSide[]).flatMap(side => {
    const bones = characterViewOf(manifest).bones[side]
    if (!bones) return []
    return [{ side, profile: autoMapped(bones, profileOn(manifest, side), locked) }]
  })
  return commit(manifest, changed, 'autoMap')
}

/**
 * ADS's `RetargetAlignment`: one bone's turn in the reference pose a transfer is measured from,
 * in degrees; an axis not given keeps its exact angle; null takes the bone back to the file's.
 */
export async function setReferencePose(
  manifest: string,
  side: MappingSide,
  bone: string,
  rotation: Partial<Vector3> | null,
): Promise<boolean> {
  const bones = sideBones(manifest, side)
  hasBone(bones, bone)
  const profile = profileOn(manifest, side)
  const { [bone]: held, ...others } = profile.restPose ?? {}
  if (rotation === null)
    return commit(
      manifest,
      [{ side, profile: { ...profile, restPose: others } }],
      'setReferencePose',
    )
  const found = bones.find(one => one.name === bone)
  const rest = held ?? (found ? transformOf(found) : null)
  if (!rest) return false
  const turned = {
    x: rotation.x === undefined ? rest.rotation.x : rotation.x * DEG,
    y: rotation.y === undefined ? rest.rotation.y : rotation.y * DEG,
    z: rotation.z === undefined ? rest.rotation.z : rotation.z * DEG,
  }
  return commit(
    manifest,
    [
      {
        side,
        profile: { ...profile, restPose: { ...others, [bone]: { ...rest, rotation: turned } } },
      },
    ],
    'setReferencePose',
  )
}

/** The automatic alignment: one side's limbs turned to point as the other side's do at rest. */
export async function alignPose(manifest: string, side: MappingSide): Promise<boolean> {
  const other: MappingSide = side === 'target' ? 'source' : 'target'
  const moved = { bones: sideBones(manifest, side), profile: profileOn(manifest, side) }
  const toward = { bones: sideBones(manifest, other), profile: profileOn(manifest, other) }
  const restPose = alignedPose(moved, toward)
  return commit(manifest, [{ side, profile: { ...moved.profile, restPose } }], 'alignPose')
}

/** The whole reference pose of a side back to its file's. */
export async function resetPose(manifest: string, side: MappingSide): Promise<boolean> {
  const { restPose: _gone, ...profile } = profileOn(manifest, side)
  return commit(manifest, [{ side, profile }], 'resetPose')
}

/**
 * A retarget chain set by hand on one side: from `start` down to `end`. `null` takes it
 * away; `undefined` gives back the one its roles spell. `chain` is one of `CHAIN_NAMES`, as the
 * action's input allows.
 */
export async function setChain(
  manifest: string,
  side: MappingSide,
  chain: string,
  bones: RetargetChain | null | undefined,
): Promise<boolean> {
  const skeleton = sideBones(manifest, side)
  if (bones) {
    hasBone(skeleton, bones.start)
    hasBone(skeleton, bones.end)
  }
  const profile = profileOn(manifest, side)
  const chains = withoutKey(profile.chains ?? {}, chain)
  const next: RetargetProfile = {
    ...profile,
    chains: bones === undefined ? chains : { ...chains, [chain]: bones },
  }
  return commit(manifest, [{ side, profile: next }], 'setChain')
}

/**
 * The chain mapping: which of the motion's chains a chain of the character reads. `null`
 * reads none (it holds its reference pose); `undefined` reads the one of its own name. Both are
 * among `CHAIN_NAMES`, as the action's input allows.
 */
export async function mapChain(
  manifest: string,
  chain: string,
  from: string | null | undefined,
): Promise<boolean> {
  const profile = profileOn(manifest, 'target')
  const sources = withoutKey(profile.chainSources ?? {}, chain)
  const next: RetargetProfile = {
    ...profile,
    chainSources: from === undefined ? sources : { ...sources, [chain]: from },
  }
  return commit(manifest, [{ side: 'target', profile: next }], 'mapChain')
}

/**
 * A saved profile laid over a side's own — what « reuse » means for a rig of other bones: the
 * roles, bones left out and reference turns of the bones both name, and the chains.
 */
export async function applyProfile(
  manifest: string,
  side: MappingSide,
  signature: string,
): Promise<boolean> {
  const saved = useSavedProfiles.getState().saved.get(signature)
  if (!saved) throw new Error(`No saved profile ${signature} (character.listProfiles)`)
  const bones = sideBones(manifest, side)
  const names = new Set(bones.map(bone => bone.name))
  let next = profileOn(manifest, side)
  for (const [bone, role] of Object.entries(saved.roles))
    if (names.has(bone)) next = profileWithRole(next, bone, role)
  for (const bone of saved.ignored ?? [])
    if (names.has(bone)) next = profileWithRole(next, bone, null)
  const restPose = Object.fromEntries(
    Object.entries(saved.restPose ?? {}).filter(([bone]) => names.has(bone)),
  )
  next = {
    ...next,
    restPose: { ...next.restPose, ...restPose },
    ...(saved.chains ? { chains: saved.chains } : {}),
    ...(saved.chainSources ? { chainSources: saved.chainSources } : {}),
  }
  return commit(manifest, [{ side, profile: next }], 'applyProfile')
}

/** Saves the tab's corrections, each skeleton named after what it was read from. */
export function saveProfiles(manifest: string) {
  const view = characterViewOf(manifest)
  const providers: Record<string, string> = {}
  if (view.bones.target) providers[profileOn(manifest, 'target').signature] = gltfName(manifest)
  if (view.bones.source && view.label)
    providers[profileOn(manifest, 'source').signature] = view.label
  return profileEdits.save(manifest, providers)
}

const vectorDegrees = ({ x, y, z }: Vector3) => ({
  x: x * TO_DEGREES,
  y: y * TO_DEGREES,
  z: z * TO_DEGREES,
})

/** The mapping as an agent reads it: each role's bone on both sides, the chains, the poses. */
export function mappingOf(manifest: string) {
  const view = characterViewOf(manifest)
  const side = (id: MappingSide) => {
    const mapped = mappingSide(manifest, id)
    if (!mapped) return null
    const { bones, choices, profile } = mapped
    return {
      signature: profile.signature,
      provider: profile.provider ?? null,
      bones: choices,
      ignored: profile.ignored ?? [],
      chains: chainsOf(bones, profile),
      referencePose: Object.fromEntries(
        Object.entries(profile.restPose ?? {}).map(([bone, rest]) => [
          bone,
          vectorDegrees(rest.rotation),
        ]),
      ),
      profile,
    }
  }
  const source = side('source')
  const target = side('target')
  return {
    source: source && { ...source, profile: undefined },
    target: target && { ...target, profile: undefined },
    roles: HUMANOID_ROLES.map(role => ({
      role,
      source: source ? boneFor(source.profile, role) || null : null,
      target: target ? boneFor(target.profile, role) || null : null,
      locked: view.locked.includes(role),
    })),
    chainSources: target?.profile.chainSources ?? {},
    dirty: profileEdits.isDirty(manifest),
  }
}
