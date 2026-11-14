import { SECOND } from '@shared/domain/time'
import { newId } from '@/helpers/ids'
import type { ActorOf } from '@/model/level'
import {
  emptySequence,
  type Sequence,
  type SequenceTemplate,
  type TrackKind,
} from '@/model/sequence'
import { addCut, ensureTrack } from '@/model/sequenceEdits'
import { presetOf } from './draft'
import { lensTrackOf, type Recipes } from './moves'
import { camerasOf, type PresetScene } from './stage'

/** Each camera bound with what a shot is animated by: where it stands, and its lens. */
function withCamerasBound(sequence: Sequence, cameras: readonly ActorOf<'camera'>[]): Sequence {
  let next = sequence
  for (const camera of cameras)
    for (const kind of [{ property: 'transform' }, lensTrackOf(camera)] satisfies TrackKind[])
      next = ensureTrack(next, camera, kind, newId).sequence
  return next
}

const empty = (template: SequenceTemplate, { level }: PresetScene) =>
  emptySequence(template, level?.id ?? null)

/** A cinematic films through the main camera from start to end; an intro also plays as the scene starts. */
const filmedWhole = (template: 'cinematic' | 'intro') => (scene: PresetScene) => {
  const base = { ...empty(template, scene), end: 8 * SECOND }
  const main = camerasOf(scene.level)[0]
  const filmed = main
    ? addCut(withCamerasBound(base, [main]), { id: newId(), cameraId: main.id, start: 0 })
    : base
  return presetOf(filmed, { playOnStart: template === 'intro' })
}

/**
 * What each of ADS's timeline templates opens on, laid on the cameras of the scene it is made
 * for: a dialogue cuts between the cameras (shot, reverse shot), a gameplay sequence loops under
 * the game's own camera, a custom one starts empty.
 */
export const ESSENTIALS = {
  cinematic: filmedWhole('cinematic'),
  dialogue: scene => {
    const base = { ...empty('dialogue', scene), end: 10 * SECOND }
    const pair = camerasOf(scene.level).slice(0, 2)
    if (pair.length === 0) return { sequence: base }
    let next = withCamerasBound(base, pair)
    const shot = 2.5 * SECOND
    for (let start = 0, turn = 0; start < base.end; start += shot, turn += 1) {
      const camera = pair[turn % pair.length]
      if (camera) next = addCut(next, { id: newId(), cameraId: camera.id, start, duration: shot })
    }
    return { sequence: next }
  },
  intro: filmedWhole('intro'),
  gameplay: scene => presetOf(empty('gameplay', scene), { loop: true }),
  custom: scene => ({ sequence: empty('custom', scene) }),
} satisfies Recipes
