import type { Object3D } from 'trillion3d'
import { sameOrder } from '@shared/collections'
import type { Us } from '@shared/domain/time'
import { isPlainRecord } from '@shared/guards'
import { act } from '@/core/actions/registry'
import { inNamedGesture } from '@/core/gesture'
import { engineSchema } from '@/engine/engineSchema'
import { newId } from '@/helpers/ids'
import { sameValues } from '@/helpers/objects'
import { actorsById } from '@/model/hierarchy'
import type { Actor, Level, Transform, Vec3 } from '@/model/level'
import { rigSettingOf } from '@/model/mounts'
import {
  appliesTo,
  EDITOR_TRACKS,
  fieldTargetsOf,
  isRigSetting,
  OWN_PROPERTIES,
  trackKey,
  type FieldTarget,
  type OwnProperty,
  type Sequence,
  type TrackKind,
} from '@/model/sequence'
import { ensureTrack, setKeys, spawnActors } from '@/model/sequenceEdits'
import { aimedPoses, type AimedPose } from '@/runtime/sequenceAim'
import { composedFrameAt, composeSequence, type ComposedSequence } from '@/runtime/sequenceCompose'
import type { ChannelValues } from '@/runtime/sequenceEval'
import { currentValues, documentFields } from '@/runtime/sequenceValues'
import { i18n } from '@/i18n/i18n'
import { writeLog } from '@/stores/editor'
import { takeLevelEdits, type LevelEditTaker } from '@/stores/level'
import { patchSequencerView, sequencerViewOf, useSequencer } from '@/stores/sequencer'
import { bandPicksIn } from './bandPicks'
import { fieldKind, keyableFields } from './keyableFields'
import { bindingCarrying, shownObject } from './pickedSpawn'
import { heldSequence, sequenceDocuments } from './sequenceDocuments'
import { actedScene, editsActedScene } from './workingScene'

/**
 * Auto Key: while it is on and its sequence is previewed, an edit of a bound actor in the scene
 * its tab shows — the gizmo, the Details panel, an agent's `level.setTransform` or
 * `engine.setActorFields` — keys what it changed at the head, its place, its visibility or any
 * engine setting a track keys, and the scene keeps the actor as it was: what the sequence plays is
 * in the sequence, the scene file holds the actor at rest, restored when the Sequencer closes. An
 * edit of an actor the sequence carries is keyed alike, its template kept at rest (`spawnEdited`).
 */

/** Below this a channel has not moved: the gizmo reads back what the preview wrote, give or take. */
const STILL = 1e-4

/**
 * The channels of `kind` the edit moved, the others undefined; null when none moved. A channel
 * that held no value before — an engine field the actor left to the engine — moved once given one.
 */
function movedChannels(
  kind: TrackKind,
  shown: ChannelValues | undefined,
  before: Actor,
  after: Actor,
): (number | undefined)[] | null {
  const rest = currentValues(kind, before, null)
  const now = currentValues(kind, after, null)
  let moved = false
  const values = now.map((value, at) => {
    // What the eye saw was the sequence's value where a channel is keyed, the actor's elsewhere.
    const was = shown?.[at] ?? rest[at]
    if (value === undefined || (was !== undefined && Math.abs(value - was) <= STILL))
      return undefined
    moved = true
    return value
  })
  return moved ? values : null
}

/** `after` with its own property `property` as `before` had it: the scene keeps the actor at rest. */
function ownAtRest(property: OwnProperty, before: Actor, after: Actor): Actor {
  if (property === 'transform') return { ...after, transform: before.transform }
  if (property === 'visible') return { ...after, visible: before.visible }
  if (before.kind === 'particleEffect' && after.kind === 'particleEffect')
    return { ...after, autoActivate: before.autoActivate }
  // A rig's setting, its actor's field of the track's name: a rail's mount position, a crane's arm.
  if (isRigSetting(property) && before.kind === after.kind) {
    const rest = rigSettingOf(before, property)
    return rest === undefined ? after : { ...after, [property]: rest }
  }
  return after
}

/**
 * Where an edit of an actor lands, the smallest part a Details row writes: one of its own
 * properties (`intensity`), a key of its material (`material.roughness`), of a camera's lens
 * (`cine.focalLength`) or of its look (`postProcess.vignette`), or an engine field set by name
 * (`engine.light.mobility`).
 */
type Place = readonly string[]

/** What its own tracks key — its place, its visibility, an effect's spawning —: no engine field. */
const OWN_PLACES: ReadonlySet<string> = new Set(['transform', 'visible', 'autoActivate'])

/** The keys under `at` whose values `one` and `other` differ by, each as its place. */
function differing(one: unknown, other: unknown, at: Place): Place[] {
  const a = isPlainRecord(one) ? one : {}
  const b = isPlainRecord(other) ? other : {}
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter(key => !sameValues(a[key], b[key]))
    .map(key => [...at, key])
}

/** The places the edit from `was` to `now` changed, but what its own tracks key. */
function changedPlaces(was: Actor, now: Actor): Place[] {
  return differing(was, now, []).flatMap(([key = '']) => {
    if (OWN_PLACES.has(key)) return []
    const before = valueAt(was, [key])
    const after = valueAt(now, [key])
    if (key === 'material' || key === 'cine' || key === 'postProcess')
      return differing(before, after, [key])
    if (key !== 'engine') return [[key]]
    return differing(before, after, [key]).flatMap(([, target = '']) =>
      differing(valueAt(before, [target]), valueAt(after, [target]), [key, target]),
    )
  })
}

/** What `record` holds at `place`; undefined where it holds nothing there. */
const valueAt = (record: unknown, place: Place): unknown =>
  place.reduce<unknown>((at, key) => (isPlainRecord(at) ? at[key] : undefined), record)

/** `record` with `value` at `place`, the key taken away where it is undefined. */
function setAt(
  record: Record<string, unknown>,
  place: Place,
  value: unknown,
): Record<string, unknown> {
  const [key, ...rest] = place
  if (key === undefined) return record
  const held = record[key]
  const inner: unknown =
    rest.length === 0 ? value : setAt(isPlainRecord(held) ? held : {}, rest, value)
  if (inner !== undefined) return { ...record, [key]: inner }
  const { [key]: _gone, ...kept } = record
  return kept
}

/**
 * `actor` with what `was` holds at `place` — set back from higher up where the edit made the
 * record it sits in, an engine target first set, so it goes with it.
 */
function reverted(actor: Actor, place: Place, was: Actor): Actor {
  let depth = place.length
  while (depth > 1) {
    const parent = place.slice(0, depth - 1)
    const held = valueAt(actor, parent)
    if (valueAt(was, parent) !== undefined || !isPlainRecord(held) || Object.keys(held).length > 1)
      break
    depth -= 1
  }
  const at = place.slice(0, depth)
  // `as`: one place of the actor set back to what the same actor held before the edit, its kind
  // and every other field as they are: an actor still.
  return setAt(actor, at, valueAt(was, at)) as Actor
}

/** The engine settings of `actor` that differ from `from`'s, by target and field. */
function settingsChanged(from: Actor, actor: Actor): { target: FieldTarget; field: string }[] {
  return fieldTargetsOf(actor.kind).flatMap(target =>
    differing(documentFields(from, target), documentFields(actor, target), []).map(
      ([field = '']) => ({ target, field }),
    ),
  )
}

/**
 * The engine settings of `actor` Auto Key keys, by `target.field`: those the engine's table lists
 * (`keyableFields`), the editor's own until it is read (`EDITOR_TRACKS`).
 */
function keyableKinds(actor: Actor, object: Object3D | null): ReadonlyMap<string, TrackKind> {
  const schema = engineSchema()
  const kinds = schema
    ? keyableFields(schema, actor, object).map(fieldKind)
    : EDITOR_TRACKS.filter(kind => kind.property === 'field' && appliesTo(kind, actor.kind))
  return new Map(kinds.map(kind => [trackKey(kind), kind]))
}

/** What Auto Key made of the edit of one actor: the sequence keyed, the actor as it is kept. */
type Keyed = { sequence: Sequence; kept: Actor }

/**
 * `sequence` with the edit of one of its actors, from `was` to `now`, keyed at `time` — what
 * `shown` (its frame's values, by track) and the actor at rest showed before it —, and the actor
 * kept at rest in what was keyed. Its own tracks key its place, its visibility, an effect's
 * spawning. An engine setting is keyed where a place the edit changed sets only settings a track
 * keys — itself, or what held a value already (a spot's angle and the inner one it bounds) —; a
 * place that sets none, a change of kind (a light turned into a spot, which brings its cone), or
 * one that sets a setting no track keys stays the actor's. `object`, the actor in the view, says
 * what it wears.
 */
function keyedEdit(
  sequence: Sequence,
  was: Actor,
  now: Actor,
  time: Us,
  shown: Readonly<Record<string, ChannelValues>> | undefined,
  object: Object3D | null,
): Keyed {
  let next = sequence
  let kept = now
  const key = (kind: TrackKind): boolean => {
    const moved = movedChannels(kind, shown?.[trackKey(kind)], was, now)
    if (!moved) return false
    const made = ensureTrack(next, now, kind, newId)
    next = setKeys(made.sequence, made.trackId, time, moved)
    return true
  }
  for (const property of OWN_PROPERTIES)
    if (appliesTo({ property }, now.kind) && key({ property }))
      kept = ownAtRest(property, was, kept)
  const places = fieldTargetsOf(now.kind).length > 0 ? changedPlaces(was, now) : []
  if (places.length === 0) return { sequence: next, kept }
  const kinds = keyableKinds(now, object)
  for (const place of places) {
    const leaf = place.at(-1)
    // What the place set: itself, or a setting that held a value already. One it brought along —
    // a cone a spot has, the extents of an orthographic lens — goes with it, keyed or not.
    const set = settingsChanged(reverted(now, place, was), now).filter(
      ({ target, field }) => field === leaf || documentFields(was, target)[field] !== undefined,
    )
    const settings = set.map(({ target, field }) => kinds.get(`${target}.${field}`))
    if (settings.length === 0 || settings.some(kind => kind === undefined)) continue
    let keyed = false
    for (const kind of settings) if (kind && key(kind)) keyed = true
    if (keyed) kept = reverted(kept, place, was)
  }
  return { sequence: next, kept }
}

/** A transform's nine channels: x, y, z location, rotation in degrees, scale. */
const channelsOf = ({ position, rotation, scale }: Transform): number[] => [
  ...position,
  ...rotation,
  ...scale,
]

/**
 * The edit of a camera its aim moves (`aimedPoses`), from `was` to `now`, read as its transform
 * track plays it: a place or a turn the edit changed — away from the actor at rest and from where
 * the eye saw it (`aimed`) — keyed as it is, a place it follows from (`followed`) taken off, so
 * that it plays back where it was moved, as an attachment's; what the edit left reads as its keys
 * or its rest (`shown`), keying nothing — the aim's place and turn, which the eye saw, included.
 */
function aimedEdit(
  was: Actor,
  now: Actor,
  shown: ChannelValues | undefined,
  aimed: AimedPose,
): Actor {
  const rest = channelsOf(was.transform)
  const seen = [...aimed.position, ...aimed.rotation]
  const read = channelsOf(now.transform).map((value, at) => {
    const kept = shown?.[at] ?? rest[at] ?? value
    // A scale no aim moves: as the edit has it.
    const eye = seen[at]
    if (eye === undefined) return value
    const left = (from: number | undefined) => from !== undefined && Math.abs(value - from) <= STILL
    if (left(rest[at]) || left(eye)) return kept
    return value - (at < 3 ? (aimed.followed?.[at] ?? 0) : 0)
  })
  const vec = (at: number): Vec3 => [read[at] ?? 0, read[at + 1] ?? 0, read[at + 2] ?? 0]
  return { ...now, transform: { position: vec(0), rotation: vec(3), scale: vec(6) } }
}

/** The head the sequence `path` keys an edit at: Auto Key on and the sequence previewed; else null. */
export function autoKeyHead(path: string): Us | null {
  if (useSequencer.getState().previewing !== path) return null
  const view = sequencerViewOf(path)
  return view.autoKey ? view.playhead : null
}

/**
 * The sequence Auto Key writes into now, or null: on and previewed, the edit made in the world its
 * tab shows — its working scene, the document edited (`editsActedScene`). An edit of a model's tab,
 * or of the scene while its tab shows its own stage, is the document's own.
 */
function keying(): { path: string; sequence: Sequence; time: Us } | null {
  const path = useSequencer.getState().previewing
  const time = path === null ? null : autoKeyHead(path)
  if (path === null || time === null) return null
  const sequence = heldSequence(path)
  return sequence && editsActedScene(sequence.levelId) ? { path, sequence, time } : null
}

/** The sequence `path` with its sub-sequences, as its tab previews it: what a frame is read of. */
const composedOf = (path: string, sequence: Sequence) =>
  composeSequence(sequence, heldSequence, [path])

/** The level edit `id` taken where it changed a bound actor: keyed, and the actor kept at rest. */
const autoKey: LevelEditTaker = (id, before, after) => {
  const target = keying()
  if (!target) return after
  const { path, time } = target
  const composed = composedOf(path, target.sequence)
  const frame = composedFrameAt(composed, time)
  let sequence = target.sequence
  let level = after
  const wasById = actorsById(before)
  const nowById = actorsById(after)
  let aims: ReadonlyMap<string, AimedPose> | null = null
  for (const binding of target.sequence.bindings) {
    const was = wasById.get(binding.actorId)
    const now = nowById.get(binding.actorId)
    if (!was || !now || was === now || was.kind !== now.kind) continue
    const shown = frame.bindings.find(one => one.actorId === binding.actorId)?.values
    const object = shownObject(target.sequence, binding.actorId)
    // A camera that aims: what its aim shows of its place and turn is no edit of the scene's.
    const aimed =
      binding.lookAt || binding.follow
        ? (aims ??= aimedPoses(composed, before, time)).get(binding.actorId)
        : undefined
    const edited = aimed ? aimedEdit(was, now, shown?.transform, aimed) : now
    const keyed = keyedEdit(sequence, was, edited, time, shown, object)
    sequence = keyed.sequence
    const kept = aimed ? { ...keyed.kept, transform: was.transform } : keyed.kept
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

/**
 * `sequence` with the actor `was` it carries edited to `now` — `levelSequence.updateSpawn`'s edit
 * of its template, which Details makes: with Auto Key on and the sequence `path` previewed, keyed
 * at the head as an edit of an actor of the scene is, its template kept at rest in what was keyed;
 * otherwise its template edited.
 */
export function spawnEdited(path: string, sequence: Sequence, was: Actor, now: Actor): Sequence {
  const time = autoKeyHead(path)
  if (time === null) return spawnActors(sequence, [now])
  const composed = composedOf(path, sequence)
  const shown = composedFrameAt(composed, time).bindings.find(one => one.actorId === was.id)?.values
  const aimed = aimOf(composed, sequence, was.id, time)
  const edited = aimed ? aimedEdit(was, now, shown?.transform, aimed) : now
  const keyed = keyedEdit(sequence, was, edited, time, shown, shownObject(sequence, was.id))
  const kept = aimed ? { ...keyed.kept, transform: was.transform } : keyed.kept
  return spawnActors(keyed.sequence, [sameValues(kept, was) ? was : kept])
}

/** Where the aim of the camera `id` `sequence` carries puts it at `time` (`composed`), if it aims. */
function aimOf(
  composed: ComposedSequence,
  sequence: Sequence,
  id: string,
  time: Us,
): AimedPose | undefined {
  const binding = bindingCarrying(sequence, id)
  if (!binding?.lookAt && !binding?.follow) return undefined
  const scene = actedScene(sequence.levelId)?.level ?? null
  return aimedPoses(composed, scene, time).get(id)
}

let holders = 0

/**
 * The handles let go of the actor of its own a sequence picked (`ViewportEvents.onMoveSpawn`),
 * as the reference editor moves a spawnable: Auto Key on, the channels of its transform the drag
 * moved keyed at the head, as Auto Key keys a bound actor of the scene — a camera that follows
 * another binding keyed from where that one stands, as it plays back —; off, those channels of its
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
  const view = sequencerViewOf(path)
  if (view.autoKey) {
    const sequence = heldSequence(path)
    const followed =
      sequence && bindingCarrying(sequence, id)?.follow
        ? aimOf(composedOf(path, sequence), sequence, id, view.playhead)?.followed
        : null
    const keyed = followed
      ? values.map((value, at) => (value !== null && at < 3 ? value - (followed[at] ?? 0) : value))
      : values
    // Auto Key's: the band's pick stays as it was, as for an actor of the scene.
    const input = { path, actorIds: [id], property: 'transform', values: keyed, keepPicks: true }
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
