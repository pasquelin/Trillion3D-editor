import type { HumanoidRole } from '@shared/domain/humanoid'
import { profileWithRole, type SkeletonProfile } from '@shared/domain/skeletonProfile'
import { cachedOn } from '@/engines/core/cachedOn'
import type { MotionBone } from '@/runtime/animation/motion'
import { detectedProfile, type RetargetProfile } from '@/runtime/animation/retargetProfile'

/**
 * AI Desktop Studio's `features/retarget/retargetMappingSide.ts`: one side of the bone mapping —
 * its skeleton and its profile. ADS's side holds the motion's view of its engine, which picks the
 * bone in its viewport and changes the profile in place; the engine has no skeleton to draw one
 * here (`docs/fr/ecarts-moteur.md`), and every change is a `character.*` action.
 */
export type MappingSide = 'source' | 'target'

export type RetargetMappingSide = {
  id: MappingSide
  bones: readonly MotionBone[]
  profile: RetargetProfile
  /** The bones a person may choose: the skeleton without the nodes that draw a mesh. */
  choices: readonly string[]
}

/**
 * 🛑 The INVERSE of a profile, worked out once per profile. `boneFor` walked its keys, and the
 * mapping panel asks it 104 times for a single render — twice per role of a humanoid, before a
 * single row is drawn. A profile is replaced rather than written to, so its identity is a key,
 * and the entry dies with it.
 */
const inverted = new WeakMap<SkeletonProfile, ReadonlyMap<HumanoidRole, string>>()

const bonesByRole = (profile: SkeletonProfile): ReadonlyMap<HumanoidRole, string> =>
  cachedOn(inverted, profile, () => {
    const made = new Map<HumanoidRole, string>()
    for (const [name, role] of Object.entries(profile.roles))
      if (!made.has(role)) made.set(role, name)
    return made
  })

/** The bone a profile gives a role, or nothing when the role is unmapped. */
export const boneFor = (profile: SkeletonProfile, role: HumanoidRole): string =>
  bonesByRole(profile).get(role) ?? ''

/**
 * ADS's « Auto » on one side: each role the names spell given back where nothing holds it — a
 * locked role, one already taken and a bone already given one are left as they are. The profile
 * itself when the names have nothing to give, which is what greys the button.
 */
export function autoMapped(
  bones: readonly MotionBone[],
  profile: RetargetProfile,
  locked: ReadonlySet<HumanoidRole>,
): RetargetProfile {
  let next = profile
  const taken = new Set(Object.values(next.roles))
  for (const [bone, role] of Object.entries(detectedProfile(bones).roles)) {
    if (locked.has(role) || taken.has(role) || next.roles[bone]) continue
    next = profileWithRole(next, bone, role)
    taken.add(role)
  }
  return next
}
