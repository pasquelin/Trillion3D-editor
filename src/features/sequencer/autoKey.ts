import { sameOrder } from '@shared/collections'
import { act } from '@/core/actions/registry'
import { inNamedGesture } from '@/core/gesture'
import { newId } from '@/helpers/ids'
import { sameValues } from '@/helpers/objects'
import { actorsById } from '@/model/hierarchy'
import type { Actor, Level, Transform, Vec3 } from '@/model/level'
import { appliesTo, TRACK_PROPERTIES, type Sequence, type TrackProperty } from '@/model/sequence'
import { ensureTrack, setKeys } from '@/model/sequenceEdits'
import { composedFrameAt, composeSequence } from '@/runtime/sequenceCompose'
import type { ChannelValues } from '@/runtime/sequenceEval'
import { currentValues } from '@/runtime/sequenceValues'
import { i18n } from '@/i18n/i18n'
import { writeLog } from '@/stores/editor'
import { takeLevelEdits, type LevelEditTaker } from '@/stores/level'
import { patchSequencerView, sequencerViewOf, useSequencer } from '@/stores/sequencer'
import { bandPicksIn } from './bandPicks'
import { bindingCarrying } from './pickedSpawn'
import { heldSequence, sequenceDocuments } from './sequenceDocuments'
import { editsActedScene } from './workingScene'

/**
 * Auto Key: while it is on and its sequence is previewed, an edit of a bound actor in
 * the scene its tab shows — the gizmo, the Details panel, an agent's `level.setTransform` — keys
 * the channels it changed at the head, and the scene keeps the actor as it was: what the sequence
 * plays is in the sequence, the scene file holds the actor at rest, restored when the Sequencer
 * closes.
 */

/** Below this a channel has not moved: the gizmo reads back what the preview wrote, give or take. */
const STILL = 1e-4

/** The channels of `property` the edit moved, the others undefined; null when none moved. */
function movedChannels(
  property: TrackProperty,
  shown: ChannelValues | undefined,
  before: Actor,
  after: Actor,
): (number | undefined)[] | null {
  const rest = currentValues(property, before, null)
  const now = currentValues(property, after, null)
  let moved = false
  const values = now.map((value, at) => {
    // What the eye saw was the sequence's value where a channel is keyed, the actor's elsewhere.
    const was = shown?.[at] ?? rest[at] ?? value
    if (Math.abs(value - was) <= STILL) return undefined
    moved = true
    return value
  })
  return moved ? values : null
}

/** `after` with `property` back as `before` had it: the scene keeps the actor at rest. */
function atRest(property: TrackProperty, before: Actor, after: Actor): Actor {
  switch (property) {
    case 'transform':
      return { ...after, transform: before.transform }
    case 'visible':
      return { ...after, visible: before.visible }
    case 'lightIntensity':
      return before.kind === 'light' && after.kind === 'light'
        ? { ...after, intensity: before.intensity }
        : after
    case 'lightColor':
      return before.kind === 'light' && after.kind === 'light'
        ? { ...after, color: before.color }
        : after
    case 'materialColor':
      return before.kind === 'mesh' && after.kind === 'mesh'
        ? { ...after, material: { ...after.material, color: before.material.color } }
        : after
    case 'fov':
      return before.kind === 'camera' && after.kind === 'camera'
        ? { ...after, fov: before.fov }
        : after
    case 'active':
      return before.kind === 'particleEffect' && after.kind === 'particleEffect'
        ? { ...after, autoActivate: before.autoActivate }
        : after
  }
}

/**
 * The sequence Auto Key writes into now, or null: on and previewed, the edit made in the world its
 * tab shows — its working scene, the document edited (`editsActedScene`). An edit of a model's tab,
 * or of the scene while its tab shows its own stage, is the document's own.
 */
function keying(): { path: string; sequence: Sequence } | null {
  const path = useSequencer.getState().previewing
  if (!path || !sequencerViewOf(path).autoKey) return null
  const sequence = heldSequence(path)
  return sequence && editsActedScene(sequence.levelId) ? { path, sequence } : null
}

/** The level edit `id` taken where it moved a bound actor: keyed, and the actor kept at rest. */
const autoKey: LevelEditTaker = (id, before, after) => {
  const target = keying()
  if (!target) return after
  const { path } = target
  const time = sequencerViewOf(path).playhead
  const frame = composedFrameAt(composeSequence(target.sequence, heldSequence, [path]), time)
  let sequence = target.sequence
  let level = after
  const wasById = actorsById(before)
  const nowById = actorsById(after)
  for (const binding of target.sequence.bindings) {
    const was = wasById.get(binding.actorId)
    const now = nowById.get(binding.actorId)
    if (!was || !now || was === now || was.kind !== now.kind) continue
    const shown = frame.bindings.find(one => one.actorId === binding.actorId)?.values
    let kept = now
    for (const property of TRACK_PROPERTIES) {
      if (!appliesTo(property, now.kind)) continue
      const moved = movedChannels(property, shown?.[property], was, now)
      if (!moved) continue
      const made = ensureTrack(sequence, now, property, newId)
      sequence = setKeys(made.sequence, made.trackId, time, moved)
      kept = atRest(property, was, kept)
    }
    // An actor all of whose change was keyed is the scene's own again, the very same object.
    const back = sameValues(kept, was) ? was : kept
    if (back !== now)
      level = { ...level, actors: level.actors.map(actor => (actor === now ? back : actor)) }
  }
  if (sequence === target.sequence) return after
  const keyed = sequence
  // The band's pick stays as it was — its live part: an old pick of a key gone, at the head, would
  // land on the key made there.
  const picks = sequencerViewOf(path).selected
  const live = bandPicksIn(path, target.sequence)
  if (live !== picks) patchSequencerView(path, { selected: live })
  inNamedGesture(id, () => sequenceDocuments.change(path, keyed))
  // Nothing else changed: the level is handed back as it was, so it takes no step.
  const actorsBack = sameOrder(level.actors, before.actors)
  // `as`: `Object.keys` widens the keys of a Level to string.
  const restBack = (Object.keys(after) as (keyof Level)[]).every(
    key => key === 'actors' || after[key] === before[key],
  )
  return actorsBack && restBack ? before : level
}

let holders = 0

/** A transform's nine channels: x, y, z location, rotation in degrees, scale. */
const channelsOf = ({ position, rotation, scale }: Transform): number[] => [
  ...position,
  ...rotation,
  ...scale,
]

/**
 * The handles let go of the actor of its own a sequence picked (`ViewportEvents.onMoveSpawn`),
 * as the reference editor moves a spawnable: Auto Key on, the channels of its transform the drag
 * moved keyed at the head, as Auto Key keys a bound actor of the scene; off, those channels of its
 * place at rest moved (`levelSequence.updateSpawn`), where it stands while its transform track
 * keys nothing — save the channels that track keys, which only Auto Key or a key changes: written
 * nowhere, the log says so. One step of the sequence previewed, none for a drag that moved only
 * keyed channels. Answers whether it wrote the sequence: one written nowhere leaves the stand-in to
 * be put back where the sequence holds it.
 */
export function moveSpawn(id: string, from: Transform, to: Transform): boolean {
  const path = useSequencer.getState().previewing
  if (!path) return false
  const was = channelsOf(from)
  const values = channelsOf(to).map((value, at) =>
    Math.abs(value - (was[at] ?? value)) <= STILL ? null : value,
  )
  if (values.every(value => value === null)) return false
  if (sequencerViewOf(path).autoKey) {
    // Auto Key's: the band's pick stays as it was, as for an actor of the scene.
    const input = { path, actorIds: [id], property: 'transform', values, keepPicks: true }
    act('levelSequence.addKey', input, 'ui')
    return true
  }
  const binding = bindingCarrying(heldSequence(path), id)
  const rest = binding?.spawn?.transform
  if (!binding || !rest) return false
  const track = binding.tracks.find(one => one.property === 'transform')
  const keyed = (at: number) => (track?.channels[at]?.keys.length ?? 0) > 0
  if (values.some((value, at) => value !== null && keyed(at)))
    writeLog('warning', 'viewport', i18n.t('sequencer.keyedDrag', { name: binding.name }))
  const free = values.map((value, at) => (keyed(at) ? null : value))
  if (free.every(value => value === null)) return false
  const placed = channelsOf(rest).map((value, at) => free[at] ?? value)
  const vec = (at: number): Vec3 => [placed[at] ?? 0, placed[at + 1] ?? 0, placed[at + 2] ?? 0]
  const transform: Transform = { position: vec(0), rotation: vec(3), scale: vec(6) }
  act('levelSequence.updateSpawn', { path, actorId: id, patch: { transform } }, 'ui')
  return true
}

/** Auto Key listens while a sequence tab lives; the returned function lets go of it. */
export function holdAutoKey(): () => void {
  holders += 1
  takeLevelEdits(autoKey)
  return () => {
    holders -= 1
    if (holders === 0) takeLevelEdits(null)
  }
}
