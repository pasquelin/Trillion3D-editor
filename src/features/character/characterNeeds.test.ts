import { needSentence } from '@/features/details/fieldNeeds'
import { describe, expect, it } from 'vitest'
import { libraryBones } from '@/runtime/animation/motion-fixtures'
import { detectedProfile } from '@/runtime/animation/retargetProfile'
import { i18n } from '@/i18n/i18n'
import { FIELD_DISABLED } from '@/components/fieldDisabled'
import type { MotionSource } from './characterPreview'
import {
  alignPoseWaitsOn,
  autoMapWaitsOn,
  clipRowWaitsOn,
  fittingWaitsOn,
  modelWaitsOn,
  notifyWaitsOn,
  openGraphWaitsOn,
  previewWaitsOn,
  resetPoseWaitsOn,
  reuseProfileWaitsOn,
  saveMotionWaitsOn,
  saveProfileWaitsOn,
  scaleWaitsOn,
  waitingButton,
} from './characterNeeds'
import type { RetargetMappingSide } from './retargetMappingSide'

const BONES = libraryBones()
const side = (restPose?: RetargetMappingSide['profile']['restPose']): RetargetMappingSide => ({
  id: 'target',
  bones: BONES,
  choices: BONES.map(bone => bone.name),
  profile: { ...detectedProfile(BONES), ...(restPose ? { restPose } : {}) },
})
const still = { x: 0, y: 0, z: 0 }
const posedBone = (rotation = still) => ({ position: still, rotation, scale: { x: 1, y: 1, z: 1 } })
const t = i18n.t.bind(i18n)

const OWN: MotionSource = { kind: 'own', name: 'Idle' }
const LIBRARY: MotionSource = { kind: 'library', name: 'Walk' }
const FILE: MotionSource = { kind: 'file', path: 'Animations/Walk.glb' }

describe('what a row of the character face waits on', () => {
  it('fits nothing until a motion made for another skeleton is shown', () => {
    expect(fittingWaitsOn(null)).toEqual({ own: 'character.needs.motion' })
    expect(fittingWaitsOn(OWN)).toEqual({ own: 'character.needs.otherSkeleton' })
    expect(fittingWaitsOn(LIBRARY)).toBeUndefined()
  })

  it('holds the hand-set scale while the automatic one is on', () => {
    expect(scaleWaitsOn(LIBRARY, true)).toEqual({
      turn: 'off',
      names: [{ key: 'character.retarget.autoScale' }],
    })
    expect(scaleWaitsOn(LIBRARY, false)).toBeUndefined()
    expect(scaleWaitsOn(null, false)).toEqual({ own: 'character.needs.motion' })
  })

  it('has nothing to reset while the reference pose is the file’s', () => {
    expect(resetPoseWaitsOn(side())).toBeDefined()
    expect(resetPoseWaitsOn(side({}))).toBeDefined()
    expect(resetPoseWaitsOn(side({ Hips: posedBone() }))).toBeUndefined()
  })

  it('has nothing to align while the limbs already point as the other’s do', () => {
    expect(alignPoseWaitsOn(side(), side())).toEqual({ own: 'character.needs.aligned' })
    const turned = side({ LeftUpperArm: posedBone({ x: 1, y: 0, z: 0 }) })
    expect(alignPoseWaitsOn(turned, side())).toBeUndefined()
  })

  it('has nothing for « Auto » to give while every role the names spell holds its bone', () => {
    expect(autoMapWaitsOn([side(), side()], [])).toEqual({ own: 'character.needs.allMapped' })
    const free = { ...side(), profile: { ...side().profile, roles: {} } }
    expect(autoMapWaitsOn([side(), free], [])).toBeUndefined()
  })

  it('leaves a locked role to the hand, as « Auto » does', () => {
    const profile = detectedProfile(BONES)
    const { Hips: _gone, ...roles } = profile.roles
    const free = { ...side(), profile: { ...profile, roles } }
    expect(autoMapWaitsOn([free], [])).toBeUndefined()
    expect(autoMapWaitsOn([free], ['Hips'])).toEqual({ own: 'character.needs.allMapped' })
  })

  it('saves a profile only once a correction waits', () => {
    expect(saveProfileWaitsOn(false)).toBeDefined()
    expect(saveProfileWaitsOn(true)).toBeUndefined()
  })

  it('reuses a profile only once another skeleton has one', () => {
    expect(reuseProfileWaitsOn(0)).toEqual({ own: 'character.needs.otherProfile' })
    expect(reuseProfileWaitsOn(1)).toBeUndefined()
  })

  it('saves a motion only once it is adapted', () => {
    expect(saveMotionWaitsOn(null, false)).toEqual({ own: 'character.needs.motion' })
    expect(saveMotionWaitsOn(OWN, false)).toEqual({ own: 'character.needs.otherSkeleton' })
    expect(saveMotionWaitsOn(LIBRARY, false)).toEqual({ own: 'character.needs.adapted' })
    expect(saveMotionWaitsOn(LIBRARY, true)).toBeUndefined()
  })

  it('plays a preview only of a motion chosen, and of some length', () => {
    expect(previewWaitsOn(false, 0)).toEqual({ own: 'character.needs.motion' })
    expect(previewWaitsOn(true, 0)).toEqual({ own: 'character.needs.adapted' })
    expect(previewWaitsOn(true, 1.2)).toBeUndefined()
  })

  it('keeps events in a motion file only', () => {
    expect(notifyWaitsOn(null)).toEqual({ own: 'character.needs.motion' })
    expect(notifyWaitsOn(LIBRARY)).toEqual({ own: 'character.needs.motionFile' })
    expect(notifyWaitsOn(OWN)).toEqual({ own: 'character.needs.motionFile' })
    expect(notifyWaitsOn(FILE)).toBeUndefined()
  })

  it('animates nothing until the actor names a model', () => {
    expect(modelWaitsOn(false)).toEqual({
      turn: 'change',
      names: [{ key: 'inspector.fields.source' }],
    })
    expect(modelWaitsOn(true)).toBeUndefined()
  })

  it('plays nothing in the one-animation mode until a clip is chosen', () => {
    expect(clipRowWaitsOn(false)).toEqual({
      turn: 'change',
      names: [{ key: 'character.actor.clip' }],
    })
    expect(clipRowWaitsOn(true)).toBeUndefined()
  })

  it('opens no graph until one is chosen', () => {
    expect(openGraphWaitsOn('')).toEqual({
      turn: 'change',
      names: [{ key: 'character.actor.graph' }],
    })
    expect(openGraphWaitsOn('Graphs/Hero.anim.json')).toBeUndefined()
  })

  it('says each wait in words, never its key', () => {
    const waits = [
      fittingWaitsOn(null),
      fittingWaitsOn(OWN),
      scaleWaitsOn(LIBRARY, true),
      resetPoseWaitsOn(side()),
      alignPoseWaitsOn(side(), side()),
      autoMapWaitsOn([side()], []),
      saveProfileWaitsOn(false),
      reuseProfileWaitsOn(0),
      saveMotionWaitsOn(LIBRARY, false),
      notifyWaitsOn(LIBRARY),
      modelWaitsOn(false),
      clipRowWaitsOn(false),
      openGraphWaitsOn(''),
    ]
    for (const wait of waits) {
      if (!wait) throw new Error('a wait')
      expect(needSentence(t, wait, null)).not.toMatch(/character\.|details\.|inspector\./)
    }
  })
})

describe('a labelled button that waits', () => {
  const run = () => undefined

  it('stays pointable, greyed, with no action, so its tooltip can say why', () => {
    const worn = waitingButton(t, 'Explains.', { own: 'character.needs.motion' }, run)

    expect(worn['aria-disabled']).toBe(true)
    expect(worn.className).toBe(FIELD_DISABLED)
    expect(worn.onClick).toBeUndefined()
    expect(Reflect.get(worn, 'data-tooltip-content')).toMatch(/Explains\.$/)
    expect(Reflect.get(worn, 'data-tooltip-content')).not.toBe('Explains.')
  })

  it('acts as any button once nothing is waited on', () => {
    const worn = waitingButton(t, 'Explains.', undefined, run)

    expect(worn['aria-disabled']).toBeUndefined()
    expect(worn.className).toBeUndefined()
    expect(worn.onClick).toBe(run)
    expect(Reflect.get(worn, 'data-tooltip-content')).toBe('Explains.')
  })
})
