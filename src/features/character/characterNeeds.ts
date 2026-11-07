import type { TFunction } from 'i18next'
import { greyed, tipOf } from '@/components/fieldDisabled'
import { needChange, needOff, needSentence, type Need } from '@/features/details/fieldNeeds'
import { sameValues } from '@/helpers/objects'
import { alignedPose } from '@/runtime/animation/retargetAlign'
import type { HumanoidRole } from '@shared/domain/humanoid'
import type { MotionSource } from './characterPreview'
import { autoMapped, type RetargetMappingSide } from './retargetMappingSide'

/**
 * What a row of a character's Details, or of a model's Animation, waits on before it does
 * anything: it stays in sight, greyed, and its tooltip says what to do first. A shared sentence
 * (`Need`) where one fits, else one of this face's own (`character.needs.*`).
 */
export type CharacterWait = Need

type OwnNeed =
  | 'nothingToPlay'
  | 'modelShown'
  | 'motion'
  | 'otherSkeleton'
  | 'motionFile'
  | 'adapted'
  | 'turned'
  | 'aligned'
  | 'allMapped'
  | 'corrected'
  | 'otherProfile'
const OWN_NEEDS: readonly OwnNeed[] = [
  'nothingToPlay',
  'modelShown',
  'motion',
  'otherSkeleton',
  'motionFile',
  'adapted',
  'turned',
  'aligned',
  'allMapped',
  'corrected',
  'otherProfile',
]

const own = (need: OwnNeed): Need => ({ own: `character.needs.${need}` })

/** The way into a model's motions: its model has come, and has something to play. */
export function animationWaitsOn(view: {
  rigged: boolean | null
  ownClips: readonly unknown[]
  worldFailed: boolean
}): CharacterWait | undefined {
  if (view.worldFailed) return { own: 'character.document.failed' }
  if (view.rigged === null) return own('modelShown')
  return !view.rigged && view.ownClips.length === 0 ? own('nothingToPlay') : undefined
}

/**
 * The fitting's rows. `characterPreview.ts` `adapted`: a clip of the model's own is played as it
 * is, whatever they say; `characterDocs.ts` `lookAt`: with no motion they fit nothing yet, and the
 * next motion's name replaces the one typed.
 */
export function fittingWaitsOn(source: MotionSource | null): CharacterWait | undefined {
  if (!source) return own('motion')
  return source.kind === 'own' ? own('otherSkeleton') : undefined
}

/** `retarget.ts`: `options.scale ?? …`, a scale set by hand is read only with no automatic one. */
export const scaleWaitsOn = (
  source: MotionSource | null,
  auto: boolean,
): CharacterWait | undefined =>
  fittingWaitsOn(source) ?? (auto ? needOff('character.retarget.autoScale') : undefined)

/** `characterDocs.ts` `saveShown`: refused until the motion looked at is adapted. */
export const saveMotionWaitsOn = (
  source: MotionSource | null,
  adapted: boolean,
): CharacterWait | undefined => fittingWaitsOn(source) ?? (adapted ? undefined : own('adapted'))

/** `characterPreview.ts` `play`, `seek`: no look, or one of no length, has no time to go to. */
export function previewWaitsOn(chosen: boolean, duration: number): CharacterWait | undefined {
  if (!chosen) return own('motion')
  return duration > 0 ? undefined : own('adapted')
}

/** `notifyActions.ts`: a motion's events are written in its file, so only a file holds them. */
export function notifyWaitsOn(source: MotionSource | null): CharacterWait | undefined {
  if (!source) return own('motion')
  return source.kind === 'file' ? undefined : own('motionFile')
}

/** `characterMapping.ts` `resetPose`: with no bone turned, the pose already is the file's. */
export const resetPoseWaitsOn = (side: RetargetMappingSide): CharacterWait | undefined =>
  Object.keys(side.profile.restPose ?? {}).length > 0 ? undefined : own('turned')

/** `characterMapping.ts` `alignPose`: what it would write is the pose already held. */
export const alignPoseWaitsOn = (
  moved: RetargetMappingSide,
  toward: RetargetMappingSide,
): CharacterWait | undefined =>
  sameValues(alignedPose(moved, toward), moved.profile.restPose ?? {}) ? own('aligned') : undefined

/** `characterMapping.ts` `autoMap`: the names have nothing to give on either side. */
export function autoMapWaitsOn(
  sides: readonly RetargetMappingSide[],
  locked: readonly HumanoidRole[],
): CharacterWait | undefined {
  const held = new Set(locked)
  return sides.every(side => autoMapped(side.bones, side.profile, held) === side.profile)
    ? own('allMapped')
    : undefined
}

/** `profileEdits.ts` `save`: what it files is the tab's corrections; none, it writes nothing new. */
export const saveProfileWaitsOn = (dirty: boolean): CharacterWait | undefined =>
  dirty ? undefined : own('corrected')

/** `characterMapping.ts` `applyProfile`: it lays a profile saved for another skeleton. */
export const reuseProfileWaitsOn = (others: number): CharacterWait | undefined =>
  others > 0 ? undefined : own('otherProfile')

/** `modelAnimator.ts` `bind`: no model loaded, the animator has nothing to pose. */
export const modelWaitsOn = (named: boolean): CharacterWait | undefined =>
  named ? undefined : needChange('inspector.fields.source')

/** `modelAnimator.ts` `configure`: the one-animation mode plays nothing until a clip is named. */
export const clipRowWaitsOn = (chosen: boolean): CharacterWait | undefined =>
  chosen ? undefined : needChange('character.actor.clip')

export const openGraphWaitsOn = (graph: string): CharacterWait | undefined =>
  graph ? undefined : needChange('character.actor.graph')

/**
 * What a labelled `Button` wears while it waits. Not `disabled`, which takes its pointer events
 * and so the tooltip, the one place that says why; the look is the waiting fields' own.
 */
export function waitingButton(
  t: TFunction,
  hint: string,
  wait: CharacterWait | undefined,
  run: () => void,
) {
  const tip = tipOf(hint, wait && needSentence(t, wait, null))
  return wait
    ? { ...greyed(true, tip), onClick: undefined }
    : { ...tip, 'aria-disabled': undefined, className: undefined, onClick: run }
}

/** The keys `own` reads its own sentences under, which no call spells whole. */
export const CHARACTER_NEED_KEYS: readonly string[] = OWN_NEEDS.map(
  need => `character.needs.${need}`,
)
