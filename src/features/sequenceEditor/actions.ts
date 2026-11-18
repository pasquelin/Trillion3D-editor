import type { Object3D } from 'trillion3d'
import { z } from 'zod'
import { defined } from '@shared/guards'
import { orElse } from '@shared/promises'
import { frameDuration, secondsToUs, snapToFrame, usToSeconds, type Us } from '@shared/domain/time'
import {
  defineAction,
  editContext,
  ofModule,
  RefusalForPerson,
  refusalOfModules,
  type ActionDef,
} from '@/core/actions/registry'
import { loadEngineSchema, requireEngineSchema, type EngineSchema } from '@/engine/engineSchema'
import { filmCameraIn } from '@/engine/openProjectModules'
import { currentViewport } from '@/engine/viewportRegistry'
import { createFields, fileFamily } from '@/features/document/fileDocumentFamily'
import { KEPT, LeavingAnswer } from '@/features/shell/Document/unsavedDocuments'
import { enterSequence, sequenceEditorTrail, shownSequence } from '@/features/shell/documents'
import { labelOf } from '@/features/settings/fieldWords'
import { showSequenceEditor } from '@/features/shell/panels'
import { formatList } from '@/helpers/format'
import { newId } from '@/helpers/ids'
import { EDITOR_LOOK, uniqueName } from '@/model/factory'
import { actorsById } from '@/model/hierarchy'
import { moduleOfLens, modulesOfEdit, modulesOfNew } from '@/model/kindModules'
import { JsonValue, SequencePlaySettings, type Actor, type Level } from '@/model/level'
import { MixGroup, SoundGroup } from '@/model/sound'
import {
  appliesTo,
  CameraFocusOn,
  CameraFollow,
  CameraLookAt,
  Completion,
  CutBlend,
  EventThen,
  Extrapolation,
  FieldTarget,
  Interpolation,
  isSceneOnly,
  isSpawnable,
  MAX_FPS,
  MIN_FPS,
  moduleOfHeldTrack,
  moduleOfTrack,
  OWN_PROPERTIES,
  OwnProperty,
  SECTION_RATE,
  Sequence,
  SEQUENCE_EXTENSION,
  SequenceSub,
  spawnableRefusal,
  TangentMode,
  trackFacts,
  trackKey,
  TrackName,
  WeightMode,
  type SequenceAnimSection,
  type SequenceAudio,
  type SequenceBinding,
  type SequenceChannel,
  type SequenceEvent,
  type SequenceTrack,
  type TrackKind,
} from '@/model/sequence'
import {
  addCut,
  addLane,
  aimCamera,
  bindActors,
  carryActors,
  ensureAnimTrack,
  putSection,
  removeLane,
  removeSections,
  sectionById,
  editCut,
  editKeys,
  ensureTrack,
  keyTimes,
  keyTimesOf,
  markPlayer,
  moveKeys,
  moveStep,
  putAudio,
  putEvent,
  possessActors,
  putSub,
  removeCuts,
  removeAudio,
  removeSubs,
  spawnActors,
  removeEvents,
  removeKeys,
  removeTracks,
  renameActors,
  setKeys,
  setsKeys,
  setTrackSettings,
  trackById,
  unbind,
  type KeyAt,
} from '@/model/sequenceEdits'
import { soundDuration } from '@/runtime/audio/soundBuffers'
import { focusDistanceSkipped } from '@/runtime/lens'
import { aimedPoses, type AimedPose } from '@/runtime/sequenceAim'
import { aimsOf } from '@/runtime/sequenceCameras'
import { composedFrameAt, type ComposedSequence } from '@/runtime/sequenceCompose'
import { spawnedAt } from '@/runtime/sequenceSpawned'
import { cutAt, sectionsAt } from '@/runtime/sequenceEval'
import { newKey, settledChannel } from '@/runtime/sequenceCurve'
import { editorAssets } from '@/vfs/projectUrls'
import { currentValues } from '@/runtime/sequenceValues'
import { addActors, freshCopies, patchedActor, removeActors } from '@/model/edits'
import { comingWith, NewActor, makeActor } from '@/features/level/actions'
import { askedPatch, checkComponents } from '@/features/level/componentObjects'
import { readLevelFile } from '@/project/levelFiles'
import { isScenePath } from '@/model/project'
import {
  editLevelDocument,
  levelDocumentState,
  SCENE_DOCUMENT,
  unselectScene,
} from '@/stores/level'
import { aimed } from '@/templates/build'
import { noProject, projectFs } from '@/stores/project'
import { patchSequenceEditorView, sequenceEditorViewOf } from '@/stores/sequenceEditor'
import { LETTERBOX_ASPECTS, SAFE_FRAMES, useSequenceViewOptions } from '@/stores/sequenceView'
import { normalizePath } from '@/vfs/types'
import { clipRef, keyRef, keyRefParts, pickedIds } from '@/engines/timeline/sequenceBandRows'
import { CURVE_VIEWS } from '@/engines/timeline/sequenceCurvePainter'
import { sectionClipLength, storedSectionClip } from './animationClips'
import { bandPicksIn, keepLivePicks } from './bandPicks'
import { createSequenceFile } from './createSequence'
import { jointMove, SCENE_HISTORY } from './jointHistory'
import {
  fieldKind,
  keyableField,
  keyableFields,
  keyRefusal,
  skippedBecause,
  trackLabel,
  type KeyableField,
} from './keyableFields'
import { autoKeyHead, spawnEdited } from './autoKey'
import { boundObject, convertedFamily, pickedSpawnOf, shownObject } from './pickedSpawn'
import { sequenceDocuments } from './sequenceDocuments'
import { SEQUENCE_PRESETS, SequencePreset } from './sequenceLibrary'
import { scrubTo, setPlaying } from './sequencePlayback'
import {
  leaving,
  refuseUnsaidTrail,
  settleSequenceEditor,
  showSequence,
} from './sequenceEditorTrail'
import { composedAt } from './subSequences'
import {
  actedScene,
  scenePathOfId,
  selectedCamera,
  workingSceneSaid,
  type ActedScene,
} from './workingScene'

/**
 * The Sequence editor as agents drive it — Level Sequence editing, one action per gesture of
 * the Sequence editor. Every edit is one undoable step of that sequence's own history; times are SECONDS
 * on the sequence's clock, snapped to its frames: whole frames by default.
 */

const PATH = z
  .string()
  .optional()
  .describe(
    `The Level Sequence, a ${SEQUENCE_EXTENSION} project path such as "Sequences/Intro.seq.json". Default: the one whose tab is open — one at a time, its tracks in the Sequence editor below it (editor.state lists it among documents, kind levelSequence). One named on the Sequence editor's trail is gone back up to; any other is shown there on a trail of its own, unless the trail holds unsaved work, settled only when it ends: then it is worked on unseen.`,
  )

const SECONDS = z.number().min(0)

/** A curve over the sequence's clock, given as keys; the engine's number tracks read it. */
const CURVE_KEYS = z
  .array(
    z.object({
      time: SECONDS.describe('Seconds on the sequence clock'),
      value: z.number(),
      interpolation: Interpolation.optional().describe('Cubic by default'),
    }),
  )
  .describe('Keys of a curve; an empty list or null clears it')

/** The channel `keys` make, its extrapolations kept; undefined for none. */
function channelOf(
  keys: z.infer<typeof CURVE_KEYS> | null,
  held?: SequenceChannel,
): SequenceChannel | undefined {
  if (!keys || keys.length === 0) return undefined
  const { preInfinity, postInfinity } = held ?? {}
  return settledChannel({
    keys: keys.map(key => newKey(secondsToUs(key.time), key.value, key.interpolation ?? 'cubic')),
    ...(preInfinity ? { preInfinity } : {}),
    ...(postInfinity ? { postInfinity } : {}),
  })
}

const EVENT_FIELDS = {
  until: z
    .number()
    .min(0)
    .nullable()
    .optional()
    .describe('Seconds: told at every frame from its time to here (a repeater); null, once only'),
  fireForwards: z.boolean().optional().describe('Told when playing forwards; default true'),
  fireBackwards: z.boolean().optional().describe('Told when playing backwards; default true'),
  then: EventThen.nullable()
    .optional()
    .describe(
      "What the game does as the head passes it, no script needed, besides telling it: { kind: 'openScene', travel: { scene, start? } } takes the player to that scene (a .scene.json project path) and its Player Start of that label (absent, the one the scene names, else its first); { kind: 'playSequence', sequence } plays that sequence as game.sequence finds it (its .seq.json path, its file name, or a sequence player's name). Left without travel or sequence, it does nothing until one is given. Done each time the head passes its time — a repeater's at its start only, each lap of a loop, on a skip as the event is told —, never by the editor's preview; null takes it off",
    ),
}

/**
 * What an edit says of one optional field: nothing (undefined) keeps what the block held, and a
 * value that is the field's own default (`clears`) takes the field off, so it can always be put
 * back as it was.
 */
function settleField<T>(
  asked: T | null | undefined,
  held: T | undefined,
  clears: (value: T) => boolean,
): T | undefined {
  if (asked === undefined) return held
  return asked === null || clears(asked) ? undefined : asked
}

/** Microseconds from seconds, where given. */
const usIf = (seconds: number | undefined): Us | undefined =>
  seconds === undefined ? undefined : secondsToUs(seconds)

/** A curve edit: the keys asked over the curve held, which keeps its extrapolations. */
const curveEdit = (
  asked: z.infer<typeof CURVE_KEYS> | null | undefined,
  held: SequenceChannel | undefined,
) => (asked === undefined ? held : channelOf(asked, held))

/** The engine-only fields of an event at `at`, from what was asked over what it held. */
function eventExtras(
  sequence: Sequence,
  fields: z.infer<z.ZodObject<typeof EVENT_FIELDS>>,
  at: Us,
  held?: SequenceEvent,
) {
  // null takes the span off; a time, 0 among them, is the end of one.
  const asked =
    fields.until === undefined || fields.until === null
      ? fields.until
      : timeOf(sequence, fields.until)
  // A span that ends before it starts is one the engine refuses, and the sequence with it.
  if (typeof asked === 'number' && asked < at)
    throw new Error('until must not be before the event’s time')
  return {
    until: settleField(asked, held?.until, () => false),
    fireForwards: settleField(fields.fireForwards, held?.fireForwards, on => on),
    fireBackwards: settleField(fields.fireBackwards, held?.fireBackwards, on => on),
    then: settleField(fields.then, held?.then, () => false),
  }
}

const AUDIO_FIELDS = {
  loop: z.boolean().optional().describe('The sound loops: it is never resynced to the clock'),
  easeIn: SECONDS.optional().describe('Seconds its volume rises over from its start'),
  easeOut: SECONDS.optional().describe('Seconds its volume falls over to its end'),
  pitch: CURVE_KEYS.nullable().optional().describe('Its pitch over the clock, 1 the sound’s own'),
  volumeCurve: CURVE_KEYS.nullable().optional().describe('Its volume over the clock, times volume'),
}

/** The engine-only fields of a sound, from what was asked over what it held. */
function audioExtras(fields: z.infer<z.ZodObject<typeof AUDIO_FIELDS>>, held?: SequenceAudio) {
  return {
    loop: settleField(fields.loop, held?.loop, on => !on),
    easeIn: settleField(usIf(fields.easeIn), held?.easeIn, at => at === 0),
    easeOut: settleField(usIf(fields.easeOut), held?.easeOut, at => at === 0),
    // Both curves keep their extrapolations through an edit of their keys.
    pitch: curveEdit(fields.pitch, held?.pitch),
    volumeCurve: curveEdit(fields.volumeCurve, held?.volumeCurve),
  }
}

const PAYLOAD = z
  .record(z.string(), JsonValue)
  .describe('Data the listeners receive, e.g. { "door": "Gate" }')

const FORMAT_HINT = `A Level Sequence is a ${SEQUENCE_EXTENSION} (JSON): { format: "trillion3d.levelSequence", version: 2, template (cinematic | dialogue | intro | gameplay | custom), levelId, fps, start, end, bindings, cuts, events, audio, subs }. levelId is its working scene, the id of the scene it works with (levelSequence.link), or null. The world its tab shows is the world it acts on: while its working scene is open, that scene's world, whose actors it binds, keys, names and cuts to; otherwise a stage of its own, where it acts on what it carries alone. Bindings (an actor by id: of a scene, a possessable; or carried in spawn, a spawnable the sequence builds as it plays, its spawn.parentId null or another spawnable of the same sequence it hangs under — on its mount when that one is a camera rail, a crane or a arm camera, its transform and keys in that frame, out of the world while that one is; never an actor of a scene nor a Player binding —; player: true makes it the player's avatar wherever it plays, levelSequence.playerBinding; a camera's may aim at another binding, lookAt { bindingId, offset?, speed? }, follow { bindingId, offset? } and focusOn { bindingId, offset? }, levelSequence.aim) hold tracks; one whose actor is not in the scene it plays in plays nothing, the rest plays — ${OWN_PROPERTIES.map(property => `${property} (${trackFacts({ property }).channels.join(', ')})`).join('; ')} — spawned keys a spawnable alone, not a Player binding: it stands in the world (drawn, its light and sound on, a ragdoll of it in the physics) only while its key is 1, held from key to key, and without that track from play to stop; a spawnable of a sub-sequence stands there during that section alone —; and field tracks, any engine setting of the actor keyed: { property: "field", target (object or material on a mesh, light on a light, camera on a camera: the one its cuts look through; post on a camera: its own post-process, the fields of engine.schema cameraPostProcess camera.setPostProcess sets, its weight being camera.postProcessBlendWeight), field (the engine's name, "intensity"), type (number; integer, written rounded; bool, 0 or 1 held from key to key; enum, one option of a list held from key to key, a key's value the rank of its option in the track's options, 0 the first; color, r g b in sRGB 0-1; linearColor, r g b as the engine holds them), options (an enum's list, as the engine's table gave it when the track was made) }, one per field, which levelSequence.fields lists with their defaults, bounds and units — each track { id, property, channels, completion? }, a channel { keys, preInfinity?, postInfinity? }, a key { time (µs), value, interpolation: cubic | linear | constant, tangentMode: auto | smartAuto | user | break, arrive, leave (slopes per second), weightMode?: none | arrive | leave | both, arriveWeight?, leaveWeight? (the length of a tangent's handle, in seconds and values; only a cubic user or break key has them, the engine works an auto or smartAuto key's out and a linear key's are its chords) }. A channel goes on past its keys as preInfinity / postInfinity say: constant (the default, held), linear (the end key's slope), cycle, cycleWithOffset (each lap a lap's rise higher), oscillate (every other lap backwards) or none (no value, the actor keeps its own). completion says what a track leaves once the sequence stops or ends: keep (its last frame, the default of the game) or restore (what it found; the editor's preview always restores). A transform's rotation is in degrees, a field's value in the field's own unit (an angle in radians where the engine counts it so), colours 0-1 sRGB, bools, visible and spawned 0 or 1, an enum the rank of its option. A field track whose actor no longer holds the field (its kind, the material it wears or the engine changed) plays nothing, the others playing: levelSequence.get and evaluate say why. A model's binding may hold a Skeletal Animation track (animation: { id, lanes: [{ id, sections }], completion? }, restore by default: the model plays its own animation again): sections { clip, start, duration, offset (µs into the clip), playRate, loop, fadeIn, fadeOut (µs), endOffset? (µs cut off the clip's end), firstLoopStartOffset? (µs into the cut clip the first lap starts at), reverse?, weight? (a channel: the section's weight over the sequence's clock, 1 where it has no key) } play its clips over its own animation, lanes at once. Camera cuts { cameraId, start, duration, easeIn?, easeOut? (µs the view blends into the cut over from the camera on air before, and back to the game's camera over before its end; absent, a hard cut), blend? (cubic, the default, linear, easeIn, easeOut or easeInOut: how those blends go) } say which camera actor the game is seen through (levelSequence.editCut); events { at, name, payload, until?, fireForwards?, fireBackwards?, then? } are put on the game's bus (scripts hear game.on(name)) — with until (µs, not before at) an event is told at every frame from at to until, a repeater; fireForwards / fireBackwards (true by default) say whether playing in that direction tells it; then ({ kind: openScene, travel?: { scene, start? } } or { kind: playSequence, sequence? }) is what the game does as the head passes it, no script needed (levelSequence.editEvent). Sounds audio { path, start, duration, offset (µs into the file), volume, group?, loop?, easeIn?, easeOut? (µs the volume rises over from the start and falls over to the end), volumeCurve? (a channel, times volume; where it has no value the sound's own volume holds), pitch? (a channel, 1 the sound's own) } and sub-sequences subs { path, start, duration, offset, bias? } play on the same clock — where a sub-sequence and the sequence holding it key one channel or both have a cut on air, the higher bias wins (the outer sequence's own at 0, a nested section's added to its holder's; at a tie the outer sequence, then the section starting later; levelSequence.editSub). Settings: fps, start / end (the playback range, µs). The file holds no playback: a sequencePlayer actor of a scene plays it (level.addActor { kind: "sequencePlayer", patch: { sequence: path, when, loop, playRate, pauseAtEnd, lockControls, hidePlayer, hideHud, carryOver, skipKey, atEnd, bindings } }) — as the scene starts, as the player enters a trigger, on an event, or for a script. Scripts drive it with game.sequence(name).play() / pause() / stop() / seek(s) / skip() / onFinished(fn), or play it anew with settings of their own: game.playSequence(name, { ${Object.keys(SequencePlaySettings.shape).join(', ')} }).`
const family = fileFamily({
  kind: 'levelSequence',
  documents: sequenceDocuments,
  schema: Sequence,
  extension: SEQUENCE_EXTENSION,
  noun: 'Level Sequence',
  // One tab at a time, its tracks in the Sequence editor, on a trail of the sub-sequences gone into.
  shown: {
    current: shownSequence,
    show: showSequence,
    none: 'No Level Sequence is open in the Sequence editor',
  },
})

const valueOf = (path: string): Sequence => family.value(path)

/** One undoable step of the sequence; the change refused before it is held when it is invalid. */
const edit = (path: string | undefined, change: (sequence: Sequence) => Sequence) =>
  family.edit(path, held => family.checked(change(held)))

/** Seconds as the sequence's clock holds them: microseconds, on a frame. */
const timeOf = (sequence: Sequence, seconds: number): Us =>
  snapToFrame(secondsToUs(seconds), sequence.fps)

/**
 * Why a scene's actors are refused while a sequence's tab shows its own stage, and how to show the
 * scene: what the Sequence editor's greyed controls say too (`sequenceEditor.needs.shownScene`).
 */
const STAGE_SHOWN =
  "its tab shows its own stage, where it acts on what it carries alone: open the sequence's working scene (level.open), or link the sequence to the open scene (levelSequence.link), first"

/**
 * The scene `sequence` acts on, the one its tab shows (`actedScene`), for `what` works on that
 * scene's actors; refused while its tab shows its own stage.
 */
function shownScene(sequence: Sequence, what: string): ActedScene {
  const scene = actedScene(sequence.levelId)
  if (!scene)
    throw new Error(
      `${what} takes actors of the scene the sequence's tab shows, and ${STAGE_SHOWN}`,
    )
  return scene
}

/**
 * The actors asked for — or those selected in the scene its tab shows, else the actor of its own
 * `picked` (`levelSequence.selectSpawn`) where the action takes it —: of that scene, the sequence's
 * working scene open, or carried by the sequence (its spawnables), which alone it acts on while
 * its tab shows its own stage. By id — one it carries first, as its tab's view and its preview
 * take an id an actor of the scene shares (`shownObject`), the binding being the carried one's —,
 * else by a name only one of the two answers to.
 */
function actorsOf(
  ids: readonly string[] | undefined,
  sequence: Sequence,
  picked: Actor | null = null,
): Actor[] {
  const scene = actedScene(sequence.levelId)
  const selection = scene?.selection ?? []
  // Itself, not by its id: an actor of the scene may share it.
  if (!ids && selection.length === 0 && picked) return [picked]
  const wanted = ids ?? selection
  if (wanted.length === 0)
    throw new Error(
      scene
        ? 'No actor given and none selected: pass actorIds (level.get lists them)'
        : `No actor given: pass actorIds of actors this sequence carries — ${STAGE_SHOWN}`,
    )
  const spawned = sequence.bindings.flatMap(binding => (binding.spawn ? [binding.spawn] : []))
  const sceneActors = scene?.level.actors ?? []
  return wanted.map(id => {
    const byId = (actor: Actor) => actor.id === id
    const byName = (actor: Actor) => actor.name === id
    const found = spawned.find(byId) ?? sceneActors.find(byId)
    const inScene = sceneActors.find(byName)
    const own = spawned.find(byName)
    // A name both answer to is not guessed: the agent picks by id.
    if (!found && inScene && own)
      throw new Error(
        `${id} names both an actor of the scene (${inScene.id}) and one this sequence carries (${own.id}): pass its id`,
      )
    const actor = found ?? inScene ?? own
    if (!actor)
      throw new Error(
        scene
          ? `No actor ${id} in the scene the sequence's tab shows, nor carried by this sequence`
          : `No actor ${id} carried by this sequence: ${STAGE_SHOWN}`,
      )
    return actor
  })
}

/** The ids of the actors of the scene `sequence`'s tab shows: none on its own stage. */
const shownActorIds = (sequence: Sequence): ReadonlySet<string> =>
  new Set(actedScene(sequence.levelId)?.level.actors.map(actor => actor.id))

/** Another actor the sequence carries, which one it carries hangs under. */
const CARRIED_PARENT = z
  .string()
  .min(1)
  .describe(
    'Another actor this sequence carries (a spawnable, not a Player binding), by id or name: it hangs under that one — on its mount when it is a camera rail, a crane or an arm camera —, its transform and keys in that frame, out of the world while that one is. Never an actor of a scene, which the sequence does not own',
  )

/** A new actor of the sequence's own, as `levelSequence.spawn` takes it. */
const OwnActor = NewActor.omit({ parentId: true }).extend({ parentId: CARRIED_PARENT.optional() })

/** An actor's kind in words, with its article: `ambientSound`, an ambient sound. */
function kindWords(kind: string): string {
  const words = labelOf(kind).toLowerCase()
  return `${/^[aeiou]/.test(words) ? 'an' : 'a'} ${words}`
}

/** Kinds of actor in words, one list an agent reads: a mesh, a light, or a camera. */
const kindsWords = (kinds: readonly string[]): string =>
  formatList(kinds.map(kindWords), 'en', 'disjunction')

/** The kinds a sequence's own actors are made of, from the list `level.addActor` takes. */
const OWN_KINDS = OwnActor.shape.kind.options

/** What only a scene holds (`isSceneOnly`), in words. */
const SCENE_ONLY_WORDS = kindsWords(OWN_KINDS.filter(isSceneOnly))

/** What a sequence carries, every other kind, in words. */
const CARRIED_WORDS = kindsWords(OWN_KINDS.filter(kind => !isSceneOnly(kind)))

/** Refused when an actor of `kind` is a scene's alone (`isSceneOnly`): no sequence carries it. */
function refuseSceneOnly(kind: string): void {
  if (isSceneOnly(kind))
    throw new Error(
      `A ${kind} is a scene's own, never an actor a sequence brings itself: a sequence carries ${CARRIED_WORDS}`,
    )
}

/**
 * New actors the sequence brings itself, made as `level.addActor` makes them — a camera rig with
 * its camera hung on its mount (`comingWith`) —: named apart from the actors of the scene its tab
 * shows and the sequence's, and, where no place is given, standing where the view the actions
 * reach looks from — a camera there, looking where it looks; anything else where it looks at —, as
 * the reference editors' new camera lands at the viewport's eye; hung under another it carries
 * (`parentId`), where a new one stands, read in that one's frame.
 */
function ownActors(sequence: Sequence, input: z.infer<typeof OwnActor>): [Actor, ...Actor[]] {
  refuseSceneOnly(input.kind)
  const parentId = input.parentId === undefined ? null : carried(sequence, input.parentId).id
  const { position, target } = currentViewport()?.cameraPose() ?? EDITOR_LOOK
  const camera = input.kind === 'camera'
  const placed = parentId === null && input.position === undefined
  const made = makeActor({
    ...input,
    parentId,
    position: placed ? (camera ? position : target) : input.position,
    rotation: input.rotation ?? (placed && camera ? aimed(position, target) : undefined),
  })
  const taken = [
    ...(actedScene(sequence.levelId)?.level.actors ?? []).map(actor => actor.name),
    ...sequence.bindings.map(binding => binding.name),
  ]
  /** Named apart from those taken, the one named as asked kept so; taken in turn. */
  const named = (actor: Actor, asked = false): Actor => {
    const name = asked ? actor.name : uniqueName(actor.name, taken)
    taken.push(name)
    return name === actor.name ? actor : { ...actor, name }
  }
  return [
    named(made, Boolean(input.name)),
    ...comingWith(made)
      .slice(1)
      .map(one => named(one)),
  ]
}

/**
 * The actor `id` (or name) the sequence carries itself — a spawnable, its template —; refused for
 * any other.
 */
function carried(sequence: Sequence, id: string): Actor {
  const spawn = sequence.bindings.find(
    binding => binding.spawn && (binding.spawn.id === id || binding.spawn.name === id),
  )?.spawn
  if (!spawn)
    throw new Error(
      `No actor ${id} carried by this sequence: levelSequence.get lists its bindings, a spawnable's with spawnable: true`,
    )
  return spawn
}

/** The id of the actor the sequence carries that a patch's `parentId` hangs one under, or null. */
function parentAsked(sequence: Sequence, asked: unknown): string | null {
  if (asked === null) return null
  if (typeof asked !== 'string')
    throw new Error('parentId names another actor this sequence carries, by id or name, or is null')
  return carried(sequence, asked).id
}

const ACTORS_SAID =
  "Actor ids (or names) of the scene the sequence's tab shows — its working scene, open — or of actors the sequence carries (spawnables), which alone it acts on while its tab shows its own stage. Default: the actors selected in that scene"

const ACTOR_IDS = z.array(z.string().min(1)).optional().describe(ACTORS_SAID)

/** What keys take: as `ACTOR_IDS`, the actor of the sequence's own picked when none is selected. */
const KEYED_IDS = ACTOR_IDS.describe(
  `${ACTORS_SAID}, else the actor of the sequence's own picked (levelSequence.selectSpawn) — the one way to pick on its stage`,
)

const KEY_REF = z.object({
  trackId: z.string().min(1),
  time: SECONDS.describe(
    "Seconds: the key's very instant, as levelSequence.get lists it (copied back as given); a time the track holds no key at is refused, saying which",
  ),
})

const KEY_REFS = z
  .array(KEY_REF)
  .optional()
  .describe(
    'The keys, by track and time (levelSequence.get lists them). Default: the keys picked in the Sequence editor',
  )

const CHANNEL_KEY_REFS = z
  .array(
    KEY_REF.extend({
      channel: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe(
          "Only that channel's key (0 for x / r), as the Curve Editor moves one curve's. Default: every channel's key of the track at that time",
        ),
    }),
  )
  .optional()
  .describe(
    'The keys, by track, time and channel (levelSequence.get lists them). Default: the keys picked in the Sequence editor',
  )

/** A key as an agent names it: its track, its time in seconds (`levelSequence.get`), a channel. */
type KeyAsked = { trackId: string; time: number; channel?: number }

/**
 * The instant of the key `key` names — on its channel, or any of its track's —: its very instant,
 * the seconds read back to microseconds as `levelSequence.get` lists them, never snapped nor the
 * nearest; null when no key stands there. ONE reading of a key asked, wherever one is.
 */
function keyTimeOf(sequence: Sequence, key: KeyAsked): Us | null {
  const channels = trackById(sequence, key.trackId)?.track.channels ?? []
  const shown = key.channel === undefined ? channels : channels.slice(key.channel, key.channel + 1)
  const asked = secondsToUs(key.time)
  return shown.some(channel => channel.keys.some(one => one.time === asked)) ? asked : null
}

/** Why the keys asked are refused: those the sequence does not hold, said by what names them. */
const noKeys = (missing: readonly KeyAsked[]): string =>
  `No key ${missing.map(key => `on track ${key.trackId}${key.channel === undefined ? '' : ` channel ${key.channel}`} at ${key.time} s`).join(', ')} in this sequence: levelSequence.get lists its keys`

/**
 * The keys asked for (`keysAt`), or those picked in the Sequence editor that it still holds
 * (`bandPicksIn`); refused when there are none, or when one asked names nothing.
 */
function keysOf(path: string, sequence: Sequence, keys: KeyAsked[] | undefined): KeyAt[] {
  if (!keys) {
    const picked = bandPicksIn(path, sequence).flatMap(id => keyRefParts(id) ?? [])
    if (picked.length === 0) throw new Error('No key given and none picked: pass keys')
    return picked
  }
  if (keys.length === 0) throw new Error('No key given and none picked: pass keys')
  return keysAt(sequence, keys)
}

/**
 * Refused, as `levelSequence.addKey` refuses a key of it, when a track `trackIds` names is of a
 * module the project switched off (`moduleOfHeldTrack`): the band shows none of it, and the
 * sequence keeps its keys and settings as they are until the module is back.
 */
function refuseTracksOff(sequence: Sequence, trackIds: readonly string[]): void {
  const off = refusalOfModules(
    trackIds.map(id => {
      const track = trackById(sequence, id)?.track
      return track ? moduleOfHeldTrack(track) : undefined
    }),
  )
  if (off) throw new RefusalForPerson(off.error, off.toPerson)
}

/**
 * The keys `keys` name, each at its instant (`keyTimeOf`): refused, saying which, when one names a
 * track the sequence lacks, a channel it lacks, or no key — and when one names a track of a module
 * the project switched off (`refuseTracksOff`).
 */
function keysAt(sequence: Sequence, keys: readonly KeyAsked[]): KeyAt[] {
  const missing: KeyAsked[] = []
  const found = keys.flatMap(key => {
    const channels = trackById(sequence, key.trackId)?.track.channels.length
    if (channels === undefined) throw new Error(`No track ${key.trackId} in this sequence`)
    if (key.channel !== undefined && key.channel >= channels)
      throw new Error(
        `Track ${key.trackId} has ${channels} channels: channel is 0 to ${channels - 1}`,
      )
    const time = keyTimeOf(sequence, key)
    if (time === null) missing.push(key)
    return time === null ? [] : [{ ...key, time }]
  })
  if (missing.length > 0) throw new Error(noKeys(missing))
  refuseTracksOff(
    sequence,
    found.map(key => key.trackId),
  )
  return found
}

/** The pick of the keys `refs`, each once: keys of several channels at one instant are one. */
const keyPicks = (refs: readonly KeyAt[]): string[] => [
  ...new Set(refs.map(ref => keyRef(ref.trackId, ref.time))),
]

/** A section as an agent reads it: every time in seconds. */
const sectionInSeconds = (section: SequenceAnimSection) => ({
  id: section.id,
  clip: section.clip,
  start: usToSeconds(section.start),
  duration: usToSeconds(section.duration),
  offset: usToSeconds(section.offset),
  playRate: section.playRate,
  loop: section.loop,
  fadeIn: usToSeconds(section.fadeIn),
  fadeOut: usToSeconds(section.fadeOut),
})

/**
 * Why a field track of `actor`, shown as `object`, plays nothing; null when it plays — or when the
 * engine's schema cannot be read, which only this word waits on. A camera's focus distance shows
 * nothing where the camera hands no manual focus (`focusDistanceSkipped`), `focusing` whether its
 * binding focuses on another; a track of its own plays.
 */
function whySkipped(
  schema: EngineSchema | null,
  actor: Actor | undefined,
  object: Object3D | null,
  track: SequenceTrack,
  focusing: boolean,
): string | null {
  if (!actor || track.property !== 'field') return null
  const own = schema && skippedBecause(schema, actor, object, track)
  if (own || actor.kind !== 'camera' || track.target !== 'camera') return own
  return track.field === 'focusDistance' ? focusDistanceSkipped(actor, focusing) : null
}

/** A track as an agent reads it: what it drives, its field's name and type, its key times. */
const trackRead = (track: SequenceTrack) => ({
  id: track.id,
  property: track.property,
  ...(track.property === 'field'
    ? { target: track.target, field: track.field, type: track.type }
    : {}),
  keys: keyTimesOf([track]).map(usToSeconds),
})

/**
 * What `get` answers: the sequence, its working scene and what its tab shows, each binding named
 * after its actor now — resolved when the actor is in the scene its tab shows or carried —, the
 * head, and the trail the Sequence editor went down by to it when it shows it. Given the engine's
 * schema, each field track that plays nothing says why.
 */
function summary(path: string, schema: EngineSchema | null = null) {
  const sequence = valueOf(path)
  const scene = actedScene(sequence.levelId)?.level
  const sceneActors = scene ? actorsById(scene) : null
  const view = sequenceEditorViewOf(path)
  const { trail } = sequenceEditorTrail()
  return {
    ...family.held(path),
    sequence,
    ...workingSceneSaid(sequence),
    bindings: sequence.bindings.map(binding => {
      const actor = binding.spawn ?? sceneActors?.get(binding.actorId)
      const object = shownObject(sequence, binding.actorId)
      const focusing = binding.focusOn !== undefined
      return {
        id: binding.id,
        actorId: binding.actorId,
        actor: actor?.name ?? null,
        spawnable: binding.spawn !== undefined,
        player: binding.player === true,
        ...(binding.lookAt ? { lookAt: binding.lookAt } : {}),
        ...(binding.follow ? { follow: binding.follow } : {}),
        ...(binding.focusOn ? { focusOn: binding.focusOn } : {}),
        tracks: binding.tracks.map(track => {
          const why = whySkipped(schema, actor, object, track, focusing)
          return { ...trackRead(track), ...(why ? { skipped: why } : {}) }
        }),
        animation: binding.animation
          ? {
              trackId: binding.animation.id,
              lanes: binding.animation.lanes.map(lane => ({
                id: lane.id,
                sections: lane.sections.map(sectionInSeconds),
              })),
            }
          : null,
      }
    }),
    playhead: usToSeconds(view.playhead),
    playing: view.playing,
    lockCameraCuts: useSequenceViewOptions.getState().lockCuts,
    trail: trail.at(-1) === path ? trail : [],
  }
}

/** Each actor's field tracks a composed sequence plays, the outer sequence's over its shots'. */
function skippableTracksOf(composed: ComposedSequence): Map<string, SequenceTrack[]> {
  const found = new Map<string, SequenceTrack[]>()
  const skippable = (track: SequenceTrack) => track.property === 'field'
  const walk = (one: ComposedSequence) => {
    for (const binding of one.sequence.bindings) {
      const held = found.get(binding.actorId) ?? []
      for (const track of binding.tracks)
        if (skippable(track) && !held.some(own => trackKey(own) === trackKey(track)))
          held.push(track)
      found.set(binding.actorId, held)
    }
    for (const layer of one.layers) walk(layer.composed)
  }
  walk(composed)
  return found
}

/**
 * The actor `id` binds in what `composed` plays — one it or a sub-sequence carries first, else the
 * scene's —, and what the view the actions reach shows of it (`boundObject`).
 */
function composedActor(composed: ComposedSequence, scene: Level | undefined, id: string) {
  const viewport = currentViewport()
  const spawn = composed.spawns.find(actor => actor.id === id)
  const actor = spawn ?? (scene ? actorsById(scene).get(id) : undefined)
  const object = viewport ? boundObject(viewport, id, spawn !== undefined) : null
  return { actor, object }
}

/**
 * The tracks of `tracks` that play or show nothing on `actor`, by what names each, with why;
 * `focusing`, whether its camera keeps another binding in focus as the sequence plays.
 */
function skippedIn(
  schema: EngineSchema | null,
  { actor, object }: { actor: Actor | undefined; object: Object3D | null },
  tracks: readonly SequenceTrack[],
  focusing: boolean,
) {
  const said = tracks.flatMap(track => {
    const why = whySkipped(schema, actor, object, track, focusing)
    return why ? [[trackKey(track), why]] : []
  })
  return said.length > 0 ? { skipped: Object.fromEntries(said) } : {}
}

/** A camera's pose as its aim plays it, as an agent reads it; nothing where it aims at none. */
const aimedOf = (pose: AimedPose | undefined) =>
  pose ? { aimed: { position: pose.position, rotation: pose.rotation } } : {}

/**
 * The track `name` names on `actor` of `sequence`, with its field where it is one; refused where it
 * means nothing there. A field is looked up in the engine's schema, which `readFor` read first,
 * against what the view the actions reach shows of the actor (`shownObject`).
 */
function trackOf(
  sequence: Sequence,
  actor: Actor,
  name: TrackName,
): { kind: TrackKind; field?: KeyableField } {
  if (typeof name === 'string') {
    const kind: TrackKind = { property: name }
    const spawnable = sequence.bindings.some(
      binding => binding.actorId === actor.id && isSpawnable(binding),
    )
    if (name === 'spawned' && !spawnable)
      throw new Error(
        `A spawned track keys a spawnable alone (levelSequence.spawn), never a Player binding: ${actor.name} is not one`,
      )
    if (!appliesTo(kind, actor.kind, spawnable))
      throw new Error(`A ${name} track does not apply to ${actor.name} (${actor.kind})`)
    return { kind }
  }
  const schema = requireEngineSchema()
  const object = shownObject(sequence, actor.id)
  const field = keyableField(schema, actor, object, name.target, name.field)
  if (typeof field === 'string') throw new Error(field)
  return { kind: fieldKind(field), field }
}

/** The engine's schema, read where `names` name a field (`trackOf`): the other tracks wait on
 *  nothing, and take none. */
async function readFor(names: readonly TrackName[]): Promise<EngineSchema | null> {
  return names.some(name => typeof name !== 'string') ? loadEngineSchema() : null
}

/** A key's value an agent gives: a number, or an option of an enum field by its name. */
const KEY_VALUE = z.union([z.number(), z.string().min(1)]).nullable()

/**
 * The numbers `values` key a track of `kind` with, refused unless it takes each (`keyRefusal`): an
 * option by its name or its rank, a held state 0 or 1, a number the engine's rule of its field
 * takes. Those past its channels key nothing, as on any track (`setKeys`).
 */
function keyValuesOf(
  schema: EngineSchema | null,
  kind: TrackKind,
  values: readonly (number | string | null)[],
): (number | undefined)[] {
  const name = trackLabel(kind)
  const options = kind.property === 'field' ? kind.options : undefined
  const { channels } = trackFacts(kind)
  return values.map((value, at) => {
    if (value === null || at >= channels.length) return undefined
    const number = typeof value === 'string' ? rankOf(name, options, value) : value
    const refusal = keyRefusal(schema, kind, number)
    if (refusal) throw new Error(refusal)
    return number
  })
}

/** The rank of `option` among `options`, an enum's; refused for one it lacks, or for numbers. */
function rankOf(name: string, options: readonly string[] | undefined, option: string): number {
  if (!options) throw new Error(`${name} takes numbers, not "${option}"`)
  const rank = options.indexOf(option)
  if (rank < 0)
    throw new Error(
      `${name} takes one of ${options.join(', ')} (or its rank, 0 the first), not ${option}`,
    )
  return rank
}

const READ_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'levelSequence.list',
    title: 'actions.levelSequence.list',
    description: `Lists the Level Sequences (${SEQUENCE_EXTENSION}) of the project: path, levelId (the id of the scene each works with, its working scene; null for none), range in seconds, counts of bindings, cuts and events, whether the editor holds unsaved changes of it. Also the templates levelSequence.create takes. What plays one in a scene is a sequencePlayer actor (level.find { kind: "sequencePlayer" }).`,
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: async () => ({
      sequences: await family.list(sequence => ({
        levelId: sequence.levelId,
        start: usToSeconds(sequence.start),
        end: usToSeconds(sequence.end),
        fps: sequence.fps,
        bindings: sequence.bindings.length,
        cuts: sequence.cuts.length,
        events: sequence.events.length,
      })),
      templates: SEQUENCE_PRESETS,
    }),
  }),
  defineAction({
    name: 'levelSequence.get',
    title: 'actions.levelSequence.get',
    description: `Reads a Level Sequence as the editor holds it (unsaved edits included) and shows it in the Sequence editor: the whole sequence (times in µs); workingScene, the scene it works with (levelSequence.link), null for none: { id, open: whether it is the scene open, path: its scene file — found among the project's scenes when it is not open, null when none is it any more — and name while open }; tabShows: what its tab shows, "scene" (the open scene's world, live, when that is its working scene) or "stage" (a stage of its own: the sky, lights and grid of a new empty scene and only what the sequence carries — its spawnables, its cameras —, for a sequence of no scene or of a scene not open); its bindings with the actor each names in the scene its tab shows (its working scene, open) or carries (null when neither: unresolved, it plays nothing while the rest plays) — a spawnable's spawned: whether it stands in the world at the playhead, as its Spawned track and its sections say — and each track's key times in seconds — a field track its target, field and type, and skipped: why it plays nothing, where it does not —, the playhead and whether it plays, and trail: the sequences the Sequence editor went down through to it (levelSequence.enterSub), outermost first, it last — empty when the Sequence editor does not show it. ${FORMAT_HINT}`,
    input: z.object({ path: PATH }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => {
      const at = await family.target(path)
      const read = summary(at, await orElse(loadEngineSchema(), null))
      const composed = await composedAt(at, valueOf(at))
      const head = sequenceEditorViewOf(at).playhead
      const said = {
        ...read,
        bindings: read.bindings.map(binding =>
          binding.spawnable
            ? { ...binding, spawned: spawnedAt(composed, binding.actorId, head) }
            : binding,
        ),
      }
      const scene = said.workingScene
      if (!scene || scene.open) return said
      // Not open: its file is looked for, so an agent can open it (level.open) or link another.
      const found = await scenePathOfId(projectFs(), scene.id)
      return { ...said, workingScene: { ...scene, path: found } }
    },
  }),
  defineAction({
    name: 'levelSequence.evaluate',
    title: 'actions.levelSequence.evaluate',
    description:
      "What a Level Sequence says at a time, its sub-sequences playing with it: each bound actor's channel values by track (transform, visible, active, spawned, mountPosition, or a field as target.field: light.intensity, camera.focalLength; null where a channel has no key, the actor keeping its own), skipped: the field tracks that play nothing on it — a camera's focusDistance where it hands no manual focus —, each with why, the Skeletal Animation sections under the head (null for an actor without that track), aimed: a camera that aims (levelSequence.aim) where its aim puts it as it plays, in the world — { position, rotation (degrees) }, following its target and turned to the point it looks at, a Player binding's on the actor it previews on; absent where no target of it plays —, the camera cut on air (null while its camera is out of the world: the game's view shows), and spawned: each spawnable it carries, its sub-sequences' too, by actor id, true where it stands in the world then (its Spawned track at 1 or none, inside its section). Use it to check keys and interpolation without playing.",
    input: z.object({ path: PATH, time: SECONDS.describe('Seconds on the sequence clock') }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, time }) => {
      const at = await family.target(path, false)
      const sequence = valueOf(at)
      const composed = await composedAt(at, sequence)
      const head = secondsToUs(time)
      const frame = composedFrameAt(composed, head)
      const schema = await orElse(loadEngineSchema(), null)
      const skippable = skippableTracksOf(composed)
      const aims = aimsOf(composed)
      const scene = actedScene(sequence.levelId)?.level
      const aimed = aimedPoses(composed, frame, aims, scene ?? null, head)
      return {
        bindings: frame.bindings.map(binding => ({
          actorId: binding.actorId,
          ...aimedOf(aimed.get(binding.actorId)),
          values: Object.fromEntries(
            Object.entries(binding.values).map(([key, values]) => [
              key,
              values.map(value => value ?? null),
            ]),
          ),
          ...skippedIn(
            schema,
            composedActor(composed, scene, binding.actorId),
            skippable.get(binding.actorId) ?? [],
            Boolean(aims.get(binding.actorId)?.focus),
          ),
          animation: binding.animation
            ? sectionsAt(binding.animation.lanes, binding.animation.time).map(sectionInSeconds)
            : null,
        })),
        // Out of the world, its camera shows nothing: the game's view meanwhile (`sequenceSpec.ts`).
        cut: frame.cut && spawnedAt(composed, frame.cut.cameraId, head) ? frame.cut : null,
        spawned: Object.fromEntries(
          composed.spawns.map(actor => [actor.id, spawnedAt(composed, actor.id, head)]),
        ),
      }
    },
  }),
  defineAction({
    name: 'levelSequence.fields',
    title: 'actions.levelSequence.fields',
    description:
      "Lists the engine settings of actors that a field track can key — the « + Track » list of every animatable property: each with its target (object or material on a mesh, light on a light, camera on a camera: the one its cuts look through; post on a camera: its own post-process — saturation, vignette, exposure… —, a field it leaves to the world keyed all the same, its weight being camera.postProcessBlendWeight), field (the engine's name), type (number; integer, written rounded; bool, 0 or 1; enum, one of its options, keyed by rank; color, r g b in sRGB 0-1; linearColor, r g b as the engine holds them), options (an enum's list, in the engine's order), channels, default (what a fresh object of the actor's kind holds, per channel, an enum's as the rank of its option; absent where the engine works it out), value (what the actor holds now, as « Add key » keys it; null where nothing says), the bounds, notch and unit the engine gives it (minimum, exclusiveMinimum, maximum, exclusiveMaximum, step, unit: an angle in radians where the engine counts it so), and unset: true for one the engine works out itself until the actor gives it a value (engine.setActorFields), whose track plays nothing until then. levelSequence.addTrack { target, field } adds one. Actors of the scene the sequence's tab shows (its working scene, open) or carried by the sequence (spawnables), as levelSequence.addKey takes them, or a binding's actor.",
    input: z.object({
      path: PATH,
      actorIds: KEYED_IDS,
      bindingId: z.string().min(1).optional().describe("A binding's actor, by the binding's id"),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, actorIds, bindingId }) => {
      const at = await family.target(path, false)
      const sequence = valueOf(at)
      const bound = bindingId ? sequence.bindings.find(one => one.id === bindingId) : undefined
      if (bindingId && !bound) throw new Error(`No binding ${bindingId} in this sequence`)
      // A camera's lens it names none of is read off the film camera (`currentValues`).
      const [schema] = await Promise.all([loadEngineSchema(), filmCameraIn()])
      const ids = bound ? [bound.actorId] : actorIds
      const actors = actorsOf(ids, sequence, pickedSpawnOf(at))
      return {
        actors: actors.map(actor => {
          const object = shownObject(sequence, actor.id)
          return {
            actorId: actor.id,
            name: actor.name,
            kind: actor.kind,
            fields: keyableFields(schema, actor, object).map(field => ({
              ...field,
              value: currentValues(fieldKind(field), actor, object).map(value => value ?? null),
            })),
          }
        }),
      }
    },
  }),
]

/** What a sequence of version 1 held of how it plays: its sequence player's since (`level.ts`). */
const MOVED_PLAYBACK = ['loop', 'playRate', 'pauseAtEnd', 'playOnStart']

/**
 * What `levelSequence.settings` answers an agent passing a setting it no longer takes: the
 * playback the file no longer holds, or the scene it works with, which `levelSequence.link` sets.
 */
function movedSetting(issue: z.core.$ZodRawIssue): string | undefined {
  if (issue.code !== 'unrecognized_keys') return undefined
  if (issue.keys.some(key => MOVED_PLAYBACK.includes(key)))
    return `${issue.keys.join(', ')}: how a sequence plays is no longer the sequence's but the sequencePlayer actor's that plays it in a scene — loop, playRate, pauseAtEnd, and when for play on start (level.find { kind: "sequencePlayer" }, then level.updateActor; level.addActor { kind: "sequencePlayer", patch: { sequence: path } } places one)`
  if (issue.keys.includes('claimOpenScene'))
    return 'claimOpenScene: the scene a sequence works with is set by levelSequence.link { path, scene: a scene file of the project, or null for none }'
  return undefined
}

// Strict: it once took the playback and the scene it animates, and an agent that still passes
// them must learn where they went.
const SETTINGS_INPUT = z.strictObject(
  {
    path: PATH,
    fps: z
      .number()
      .min(MIN_FPS)
      .max(MAX_FPS)
      .optional()
      .describe('Frames per second the ruler counts and the head snaps to'),
    start: SECONDS.optional().describe('Seconds: where the playback range starts'),
    end: z.number().positive().optional().describe('Seconds: where the playback range ends'),
  },
  { error: movedSetting },
)

/** A working scene as an action takes it: a scene file of the project, or null for none. */
const SCENE_LINK = z
  .string()
  .min(1)
  .nullable()
  .describe(
    'The scene the sequence works with, its working scene: a scene file of the project such as "Scenes/Main.scene.json" — while it is open, the sequence’s tab shows its world —, or null for none: the tab then shows a stage of its own (the sky, lights and grid of a new empty scene, and only what the sequence carries). The world its tab shows is the world it acts on: the actors of that scene are bound and keyed while it is open, only what the sequence carries otherwise. It plays in any scene',
  )

/**
 * The scene `path` names, as the editor holds it when it is the one open, else as its file says —
 * read whole: a file that is no valid scene is refused, saying why.
 */
async function linkedScene(path: string): Promise<Level> {
  const open = levelDocumentState(SCENE_DOCUMENT)
  const at = normalizePath(path)
  if (open?.level && open.path === at) return open.level
  if (!isScenePath(at))
    throw new Error(`No scene at ${at}: a scene file of the project (files.list)`)
  return readLevelFile(at)
}

const FILE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'levelSequence.create',
    title: 'actions.levelSequence.create',
    description: `Creates a Level Sequence in <name>${SEQUENCE_EXTENSION} of the folder of the sequences role (Sequences by default, found by its role marker, laid down if missing) or of folder, opens it in its tab — the open scene's world when it works with that scene, else a stage of its own —, its tracks in the Sequence editor below, and returns its path and content. scene says the scene it works with (its working scene, changed later by levelSequence.link): the open scene by default — behind a model or an avatar edited in front of it too —, none when no scene is open; null for none; or another scene file of the project, which it is built from without opening it — one holding the open scene's id, a copy of its file, is the open scene, as the sequence's tab shows it. One sequence is open at a time: the new one takes the open one's tab and starts a trail of its own, ending the one shown, whose unsaved work — every sequence it went into — saveFirst saves or discardUnsaved drops first; said neither, the call is refused before anything is made, its folder included. open: false makes the file alone; shown says whether its tab shows it — not when new work landed on its trail meanwhile, which keeps that trail. Templates: AI Desktop Studio's five open blank on the cameras of the scene it works with: cinematic (8 s through the main camera: a cut and its transform and fov tracks), dialogue (10 s cutting between the first two cameras every 2.5 s), intro (the cinematic, played as the scene starts), gameplay (looping under the game's own camera, for a script), custom (empty, 5 s). All the others come keyed, built from that scene (never from the actors of a model or an avatar edited in front of it): the main camera (else one the sequence carries), the actor selected alone in the open scene as subject, while the scene is what the tab edited shows — its own tab, or a Level Sequence's showing it, never a sequence's own stage — (else the scene's first prop, else a stand-in it carries), the selected or first light (else one it carries); moves are measured from each actor's current pose, and named beats are events a script hears with game.on. Working with no scene, a keyed template brings every camera, subject and light it needs itself, and ADS's five open blank. A preset played on start or looping places its sequencePlayer actor in the scene it works with while that scene is the one open, behind a model or an avatar in front too, playing it so, one undoable step of the scene's (player: its id in the answer; playerScene: the scene file that holds it — the open scene's, a copy of its file named aside —, null before it has one); working with no scene, with one not open, or another scene opened meanwhile (a copy of its file too), it places none, and playerNotPlaced says why and gives the level.addActor call that places one. library.list { kind: "levelSequence" } says what each does, by family. ${FORMAT_HINT}`,
    input: LeavingAnswer.extend({
      template: SequencePreset.default('cinematic'),
      scene: SCENE_LINK.optional(),
      ...createFields('Intro', 'sequences'),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ template, name, folder, open, scene, ...answer }, source) => {
      // Unsaid, the scene open; none said, none, the template bringing all it needs itself; a scene
      // file, that scene, read without opening it unless it is the one open.
      const from = typeof scene === 'string' ? await linkedScene(scene) : scene
      // Needing no wait, said before its folder is laid down.
      if (open) refuseUnsaidTrail(source, answer)
      // A template keys a film camera's focal length for the field it draws (`keyLens`).
      await filmCameraIn()
      // Its folder and name claimed first, the Sequence editor settled then, before the file is made: a
      // name taken drops nothing, and a refusal leaves no file nobody asked for.
      const { leave, drop } = leaving(() => settleSequenceEditor(source, answer))
      let made: Awaited<ReturnType<typeof createSequenceFile>>
      try {
        made = await createSequenceFile({
          template,
          name,
          folder,
          scene: from,
          leave: open ? leave : undefined,
        })
      } finally {
        // In the tick the Sequence editor shows the new one: its view of the one left would read it back.
        drop()
      }
      if (!made) return KEPT
      if (open) family.open(made.path)
      // Work landing on the trail while it was settled keeps it there: said as it is.
      return { ...made, shown: shownSequence() === made.path }
    },
  }),
  defineAction({
    name: 'levelSequence.set',
    title: 'actions.levelSequence.set',
    description: `Replaces a Level Sequence whole (one undoable step when the file was readable; written at once when it was not). Prefer the finer actions. ${FORMAT_HINT}`,
    input: z.object({ path: z.string().min(1), sequence: Sequence }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, sequence }) => family.replace(path, sequence),
  }),
  ...family.historyActions({
    path: PATH,
    save: `Writes a Level Sequence to its ${SEQUENCE_EXTENSION}, the sequence as JSON.`,
    undo: `Undoes the last edit of a Level Sequence (⌘Z in its tab). The sequence whose tab is open showing the scene — its working scene, open and edited — shares ⌘Z with it: the most recent step of the two histories, the scene's and the sequence's, is undone, whichever tab is in front, and \`history\` says which ("${SCENE_HISTORY}" or the sequence's path), as level.undo does. Any other sequence — one whose tab shows its own stage among them — undoes its own history alone, never a step of the scene.`,
    redo: `Redoes the last undone edit of a Level Sequence (⇧⌘Z in its tab). For the sequence whose tab is open showing the scene, the step redone is the one undone last of the two histories, and \`history\` says which ("${SCENE_HISTORY}" or the sequence's path).`,
    joint: jointMove,
  }),
]

const SECTION_FIELDS = {
  offset: SECONDS.optional().describe(
    "Start offset: seconds into the clip, on the clip's own clock, where it starts",
  ),
  duration: z
    .number()
    .positive()
    .optional()
    .describe('Seconds on the band; past the clip, a looping section plays it again'),
  playRate: z
    .number()
    .min(SECTION_RATE.min)
    .max(SECTION_RATE.max)
    .optional()
    .describe('2 plays twice as fast'),
  loop: z
    .boolean()
    .optional()
    .describe('Plays the clip again past its end; off, it holds its last frame'),
  fadeIn: SECONDS.optional().describe(
    "Ease in, seconds: the section blends in over the one before it, or over the model's own animation",
  ),
  fadeOut: SECONDS.optional().describe(
    "Ease out, seconds: it blends out into the next one, or back to the model's own animation",
  ),
  endOffset: SECONDS.optional().describe('Seconds of the clip cut at its end'),
  firstLoopStartOffset: SECONDS.optional().describe(
    'Seconds into the cut clip where its first lap starts',
  ),
  reverse: z.boolean().optional().describe('Plays the clip backwards'),
  weight: CURVE_KEYS.nullable()
    .optional()
    .describe(
      'The section’s weight over the sequence clock (1 where it has no key); null clears it',
    ),
}

type SectionFields = z.infer<z.ZodObject<typeof SECTION_FIELDS>>

/** The engine-only fields of a section, from what was asked over what it held. */
function sectionExtras(fields: SectionFields, held?: SequenceAnimSection) {
  return {
    endOffset: settleField(usIf(fields.endOffset), held?.endOffset, at => at === 0),
    firstLoopStartOffset: settleField(
      usIf(fields.firstLoopStartOffset),
      held?.firstLoopStartOffset,
      at => at === 0,
    ),
    reverse: settleField(fields.reverse, held?.reverse, on => !on),
    weight: curveEdit(fields.weight, held?.weight),
  }
}

/** The track a section is laid on: the model's, made (and bound) when it has none. */
function trackFor(sequence: Sequence, actorId: string) {
  const [actor] = actorsOf([actorId], sequence)
  if (actor?.kind !== 'model')
    throw new Error(`Animation sections play on model actors, not ${actor?.kind ?? 'this'}`)
  return { actor, ...ensureAnimTrack(sequence, actor, newId) }
}

/**
 * A time given in seconds, or `fallback` when it is not. On the sequence's clock (a start, a
 * duration) it lands on a frame; into what a clip plays (an offset) and over a blend, as given.
 */
const framedOr = (sequence: Sequence, seconds: number | undefined, fallback: Us): Us =>
  seconds === undefined ? fallback : timeOf(sequence, seconds)

const usOr = (seconds: number | undefined, fallback: Us): Us => usIf(seconds) ?? fallback

const ANIMATION_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'levelSequence.addAnimation',
    title: 'actions.levelSequence.addAnimation',
    description: `Puts a clip on a model actor's Skeletal Animation track (« + Animation »), binding the actor and making the track first when needed: clip is a clip the model ships (model.listClips), a motion file of the project (Animations/Run.glb, retargeted onto it), or a library clip (animation.library), copied into the project on the way. From time (default the playhead) for duration seconds (default the clip's length at its rate), in lane laneId (default the first; newLane: true adds one under the others — lanes play at once and average). Over its blends (fadeIn, fadeOut) it crosses with the sections it overlaps, and with the model's own animation before the first section and after the last (its state restored). Plays in the editor's preview (scrubbing included), in play mode and in the exported game. One undoable step. Returns the sequence and sectionId.`,
    input: z.object({
      path: PATH,
      actorId: z.string().min(1).describe('The model actor (id or name)'),
      clip: z.string().min(1),
      time: SECONDS.optional().describe('Seconds. Default: the playhead'),
      laneId: z.string().min(1).optional(),
      newLane: z.boolean().optional(),
      ...SECTION_FIELDS,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, actorId, clip, time, laneId, newLane, ...fields }) => {
      const at = await family.target(path)
      const held = valueOf(at)
      const { actor } = trackFor(held, actorId)
      const stored = await storedSectionClip(actor.id, clip)
      const length = fields.duration === undefined ? await sectionClipLength(actor.id, stored) : 0
      const id = newId()
      const lane = newLane ? newId() : null
      await edit(at, sequence => {
        const made = trackFor(sequence, actorId)
        const into = secondsToUs(fields.offset ?? 0)
        const rate = fields.playRate ?? 1
        const room = Math.max(0, length - usToSeconds(into)) / rate
        const duration = fields.duration ?? room
        if (duration <= 0)
          throw new Error(`${stored} lasts ${length} s: offset is past its end, give duration`)
        const widened = lane ? addLane(made.sequence, made.trackId, lane) : made.sequence
        return putSection(widened, made.trackId, lane ?? laneId ?? made.laneId, {
          id,
          clip: stored,
          start: framedOr(sequence, time, sequenceEditorViewOf(at).playhead),
          duration: timeOf(sequence, duration),
          offset: into,
          playRate: rate,
          loop: fields.loop ?? true,
          fadeIn: secondsToUs(fields.fadeIn ?? 0),
          fadeOut: secondsToUs(fields.fadeOut ?? 0),
          ...sectionExtras(fields),
        })
      })
      patchSequenceEditorView(at, { selected: [clipRef('anim', id)] })
      return { ...summary(at), sectionId: id }
    },
  }),
  defineAction({
    name: 'levelSequence.editAnimation',
    title: 'actions.levelSequence.editAnimation',
    description:
      "Changes an animation section of a model's Skeletal Animation track (its section properties): clip (as levelSequence.addAnimation takes it), time (moves it), offset, duration, playRate, loop, fadeIn, fadeOut, endOffset, firstLoopStartOffset (seconds), reverse, weight (a curve of keys), laneId (moves it to another lane of its track). One undoable step.",
    input: z.object({
      path: PATH,
      sectionId: z.string().min(1),
      clip: z.string().min(1).optional(),
      time: SECONDS.optional(),
      laneId: z.string().min(1).optional(),
      ...SECTION_FIELDS,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, sectionId, clip, time, laneId, ...fields }) => {
      const target = await family.target(path)
      const found = sectionById(valueOf(target), sectionId)
      if (!found) throw new Error(`No animation section ${sectionId} in this sequence`)
      const stored = clip ? await storedSectionClip(found.binding.actorId, clip) : undefined
      const at = await edit(target, sequence => {
        const held = sectionById(sequence, sectionId)
        if (!held) throw new Error(`No animation section ${sectionId} in this sequence`)
        const { section } = held
        return putSection(sequence, held.track.id, laneId ?? held.lane.id, {
          ...section,
          clip: stored ?? section.clip,
          start: framedOr(sequence, time, section.start),
          duration: framedOr(sequence, fields.duration, section.duration),
          offset: usOr(fields.offset, section.offset),
          playRate: fields.playRate ?? section.playRate,
          loop: fields.loop ?? section.loop,
          fadeIn: usOr(fields.fadeIn, section.fadeIn),
          fadeOut: usOr(fields.fadeOut, section.fadeOut),
          ...sectionExtras(fields, section),
        })
      })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.removeAnimation',
    title: 'actions.levelSequence.removeAnimation',
    description:
      'Takes animation sections off their Skeletal Animation tracks (the clips stay in the project; the track and its lanes stay). One undoable step.',
    input: z.object({ path: PATH, sectionIds: z.array(z.string().min(1)).min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, sectionIds }) =>
      summary(await edit(path, sequence => removeSections(sequence, sectionIds))),
  }),
  defineAction({
    name: 'levelSequence.addAnimationLane',
    title: 'actions.levelSequence.addAnimationLane',
    description:
      "Adds an empty lane under the others on a Skeletal Animation track (ADS's sub-track): its sections play at the same time as those above, the lanes averaging. One undoable step. Returns the sequence and laneId.",
    input: z.object({ path: PATH, trackId: z.string().min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, trackId }) => {
      const laneId = newId()
      const at = await edit(path, sequence => addLane(sequence, trackId, laneId))
      return { ...summary(at), laneId }
    },
  }),
  defineAction({
    name: 'levelSequence.removeAnimationLane',
    title: 'actions.levelSequence.removeAnimationLane',
    description:
      'Removes a lane of a Skeletal Animation track with its sections; a track keeps its last lane (levelSequence.removeTrack takes the track). One undoable step.',
    input: z.object({ path: PATH, trackId: z.string().min(1), laneId: z.string().min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, trackId, laneId }) =>
      summary(await edit(path, sequence => removeLane(sequence, trackId, laneId))),
  }),
]

/**
 * The audio track's: sounds the audio module plays, beside the sequence's own animation — refused
 * while the project switches either off.
 */
const AUDIO_CLIP_ACTIONS: ActionDef[] = ofModule('audio', [
  defineAction({
    name: 'levelSequence.addAudio',
    title: 'actions.levelSequence.addAudio',
    description:
      "Puts a sound of the project on the sequence's clock (the audio track): it plays from time for its whole length (or duration seconds), from offset seconds into the file, at volume (1 as the file is), in its sound class (group: music, sfx or voice of Project Settings › Audio; absent, Master alone). Play mode, the exported game and the editor's preview play it. One undoable step.",
    input: z.object({
      path: PATH,
      sound: z.string().min(1).describe('A sound file of the project, e.g. "Audio/Theme.mp3"'),
      time: SECONDS.optional().describe('Seconds. Default: the playhead'),
      offset: SECONDS.optional().describe('Seconds into the file. Default: 0'),
      duration: z.number().positive().optional().describe("Seconds. Default: to the file's end"),
      volume: z.number().min(0).max(4).optional(),
      group: SoundGroup.optional().describe('Its sound class; absent, Master alone'),
      ...AUDIO_FIELDS,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, sound, time, offset, duration, volume, group, ...fields }) => {
      const at = await family.target(path)
      const length = await soundLength(sound)
      const id = newId()
      await edit(at, sequence => {
        const into = secondsToUs(offset ?? 0)
        if (into >= length)
          throw new Error(`${sound} lasts ${usToSeconds(length)} s: offset is past its end`)
        return putAudio(sequence, {
          id,
          path: sound,
          start: framedOr(sequence, time, sequenceEditorViewOf(at).playhead),
          offset: into,
          // Without a duration, what its file lasts: that is off the frames, and kept.
          duration: Math.min(length - into, framedOr(sequence, duration, length)),
          volume: volume ?? 1,
          ...(group ? { group } : {}),
          ...audioExtras(fields),
        })
      })
      patchSequenceEditorView(at, { selected: [clipRef('audio', id)] })
      return { ...summary(at), audioId: id }
    },
  }),
  defineAction({
    name: 'levelSequence.editAudio',
    title: 'actions.levelSequence.editAudio',
    description:
      'Moves (time), trims (offset, duration, in seconds) or changes the volume, the sound class (group: music, sfx, voice, or master for Master alone), loop, easeIn, easeOut (seconds), pitch or volumeCurve (curves of keys) of a sound of the sequence. One undoable step.',
    input: z.object({
      path: PATH,
      audioId: z.string().min(1),
      time: SECONDS.optional(),
      offset: SECONDS.optional(),
      duration: z.number().positive().optional(),
      volume: z.number().min(0).max(4).optional(),
      group: MixGroup.optional().describe('music, sfx, voice; master takes it out of any class'),
      ...AUDIO_FIELDS,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, audioId, time, offset, duration, volume, group, ...fields }) => {
      const at = await edit(path, sequence => {
        const sound = sequence.audio.find(one => one.id === audioId)
        if (!sound) throw new Error(`No sound ${audioId} in this sequence`)
        return putAudio(sequence, {
          ...sound,
          start: framedOr(sequence, time, sound.start),
          offset: usOr(offset, sound.offset),
          duration: framedOr(sequence, duration, sound.duration),
          volume: volume ?? sound.volume,
          group: group === undefined ? sound.group : group === 'master' ? undefined : group,
          ...audioExtras(fields, sound),
        })
      })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.removeAudio',
    title: 'actions.levelSequence.removeAudio',
    description:
      'Takes sounds off the sequence (the files stay in the project). One undoable step.',
    input: z.object({ path: PATH, audioIds: z.array(z.string().min(1)).min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, audioIds }) =>
      summary(await edit(path, sequence => removeAudio(sequence, audioIds))),
  }),
])

/** Refused when `value` is no key of a track `refs` name (`keyRefusal`), as `addKey` refuses it. */
function checkKeyValue(
  schema: EngineSchema | null,
  sequence: Sequence,
  refs: readonly KeyAt[],
  value: number | undefined,
) {
  if (value === undefined) return
  for (const { trackId } of refs) {
    const track = trackById(sequence, trackId)?.track
    const refusal = track ? keyRefusal(schema, track, value) : null
    if (refusal) throw new Error(refusal)
  }
}

/** What a key takes on each channel: what was read, a field's default where nothing gave it. */
const keyed = (read: readonly (number | undefined)[], field: KeyableField | undefined) =>
  read.map((value, at) => value ?? field?.default?.[at] ?? undefined)

const EDIT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'levelSequence.settings',
    title: 'actions.levelSequence.settings',
    description:
      "Sets a Level Sequence's frame rate or playback range (seconds). The scene it works with is levelSequence.link's. One undoable step; save with levelSequence.save. How it plays — loop, rate, hold the last frame, when it starts — is the sequencePlayer actor's that plays it in a scene (level.updateActor).",
    input: SETTINGS_INPUT,
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, fps, start, end }) => {
      const at = await edit(path, sequence => {
        const rate = fps ?? sequence.fps
        return {
          ...sequence,
          fps: rate,
          start: start === undefined ? sequence.start : snapToFrame(secondsToUs(start), rate),
          end: end === undefined ? sequence.end : snapToFrame(secondsToUs(end), rate),
        }
      })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.link',
    title: 'actions.levelSequence.link',
    description:
      "Sets the scene a Level Sequence works with, its working scene, as its Details' Working scene row does: a scene file of the project, or null for none. While that scene is open, the sequence's tab shows its world, live; otherwise — no scene, or one not open — a stage of its own: the sky, lights and grid of a new empty scene and only what the sequence carries (its spawnables, its cameras). Its bindings, keys and cuts stay as they are. The world its tab shows is the world it acts on: it binds, keys, names and cuts to the actors of its working scene while that scene is open — Auto Key keying their edits there, the scene sharing its ⌘Z —, and only what it carries otherwise; a binding whose actor is not in the scene it plays in plays nothing, the rest plays. The scene file is read whole: one that is no valid scene is refused, saying why. One undoable step; save with levelSequence.save.",
    input: z.object({ path: PATH, scene: SCENE_LINK }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, scene }) => {
      const levelId = scene === null ? null : (await linkedScene(scene)).id
      return summary(await edit(path, sequence => ({ ...sequence, levelId })))
    },
  }),
  defineAction({
    name: 'levelSequence.spawn',
    title: 'actions.levelSequence.spawn',
    description: `Adds an actor the sequence brings itself — a spawnable, in no scene file: built when the sequence plays (its tab's preview, play mode, the exported game), taken away when it stops —, bound with a transform track to key: a camera to cut to (levelSequence.addCut), a light, a mesh, a model, an effect, a camera rail or crane. Made as level.addActor makes one, with its fields (kind, shape, light, name, position, rotation, scale, patch): a camera rail or crane comes with its camera hung on its mount, the sequence's own too, bound with it (camera in the answer) — key the rig's mountPosition, or armLength, armPitch and armYaw, and cut to its camera. parentId hangs it under another actor the sequence carries, on that one's mount, its place read in that one's frame (unplaced, where level.addActor stands a new one); never under an actor of a scene. Unnamed, named apart from the actors of the scene its tab shows and the sequence's. Unplaced and hung under nothing, a camera stands where the view the actions reach looks from (the sequence's tab's view when it is in front), looking where it looks, and anything else where that view looks at. Refused for what only a scene holds: ${SCENE_ONLY_WORDS}. The sequence's tab shows it; the scene's own tab never does. On its tab's own stage, Place Actors, the Place menu, the tool column's add buttons and a drop make one. Its fields are edited with levelSequence.updateSpawn. One undoable step of the sequence; the scene is left as it is. Returns the sequence, actorId, bindingId and, for a rig, camera { actorId, bindingId }.`,
    input: OwnActor.extend({ path: PATH }),
    risk: 'edit',
    unavailable: noProject,
    // As `level.addActor`: a kind, or a field, of a module switched off is placed nowhere.
    module: modulesOfNew,
    run: async ({ path, ...asked }) => {
      const at = await family.target(path)
      const [actor, lens] = ownActors(valueOf(at), asked)
      await edit(at, sequence => carryActors(sequence, lens ? [actor, lens] : [actor], newId))
      const bindingOf = (one: Actor) =>
        valueOf(at).bindings.find(binding => binding.actorId === one.id)?.id ?? null
      return {
        ...summary(at),
        actorId: actor.id,
        bindingId: bindingOf(actor),
        ...(lens ? { camera: { actorId: lens.id, bindingId: bindingOf(lens) } } : {}),
      }
    },
  }),
  defineAction({
    name: 'levelSequence.updateSpawn',
    title: 'actions.levelSequence.updateSpawn',
    description:
      "Changes fields of an actor a Level Sequence carries itself (a spawnable, levelSequence.spawn), as Details does with it picked (levelSequence.selectSpawn): its default state, saved in the sequence, which it is built with whenever the sequence plays. The patch is level.updateActor's — name, visible, tags, a mesh's size and material (its maps, materialFile), a light's, a camera's, a model's source, an effect's, a sound's…, nested objects merged one level deep, a nested field null cleared; level.actorSchema lists them. transform is its place at rest — where it stands in each channel its transform track does not key, what a drag of the handles on it moves of those channels while Auto Key is off (levelSequence.autoKey); its place over the clock is that track's keys (levelSequence.addKey). With Auto Key on (levelSequence.autoKey) while the sequence is previewed, as for an actor of the scene, what the patch changes that a track keys — its place, its visibility, any engine setting levelSequence.fields lists (a light's intensity, engine.light fields…) — is keyed at the playhead instead, its template keeping its value at rest; the rest of the patch (its name…) is its template's. parentId hangs it under another actor the sequence carries (by id or name; null, under none), on that one's mount, its transform kept as numbers now read in that one's frame, as level.reparent keeps them — never under an actor of a scene, a Player binding, itself or one hung below it. Works whatever its tab shows, the scene's world or its own stage; the scene is left as it is. Its kind's own fields, or fields, of an engine module the project switched off (an effect's while the particles are off, modules.list) are refused, as level.updateActor refuses them. One undoable step of the sequence. Returns the sequence and the actor.",
    input: z.object({
      path: PATH,
      actorId: z.string().min(1).describe('The spawnable, by id or name'),
      patch: z.record(z.string(), z.unknown()),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, actorId, patch: given }) => {
      // Read without its tab, which the step itself opens (`edit`): a refused edit opens nothing.
      const target = await family.target(path, false)
      const spawn = carried(valueOf(target), actorId)
      // As `level.updateActor`: its kind and fields of a module switched off are refused — read
      // here, the actor being the sequence's, which the input names alone.
      const off = refusalOfModules(modulesOfEdit([spawn.kind], given))
      if (off) throw new RefusalForPerson(off.error, off.toPerson)
      const { parentId: under, ...rest } = given
      const patch = Object.hasOwn(given, 'parentId')
        ? { ...rest, parentId: parentAsked(valueOf(target), under) }
        : given
      const { patch: stored, asked } = askedPatch(patch, () => [spawn.components])
      checkComponents(asked)
      // Auto Key reads what a camera's lens held before and after off the film camera.
      await filmCameraIn()
      if (autoKeyHead(target) !== null) keepLivePicks(target, valueOf(target))
      const at = await edit(target, sequence => {
        const was = carried(sequence, spawn.id)
        return spawnEdited(target, sequence, was, patchedActor(was, stored))
      })
      return { ...summary(at), actor: carried(valueOf(at), spawn.id) }
    },
  }),
  defineAction({
    name: 'levelSequence.rangeToPlayhead',
    title: 'actions.levelSequence.rangeToPlayhead',
    description:
      'Moves the start or the end of the playback range to the playhead — the [ and ] keys. One undoable step.',
    input: z.object({ path: PATH, edge: z.enum(['start', 'end']) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, edge }) => {
      const at = await family.target(path)
      const head = sequenceEditorViewOf(at).playhead
      await edit(at, sequence => {
        return edge === 'start'
          ? { ...sequence, start: Math.min(head, sequence.end - frameDuration(sequence.fps)) }
          : { ...sequence, end: Math.max(head, sequence.start + frameDuration(sequence.fps)) }
      })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.bind',
    title: 'actions.levelSequence.bind',
    description:
      "Adds actors of the scene the sequence's tab shows — its working scene, open — to a Level Sequence (« Add actor to Sequence editor »), each with a transform track. Refused while its tab shows its own stage (no working scene, or one not open), where it acts on what it carries alone: open its working scene (level.open) or link it to the open scene (levelSequence.link) first. A binding whose actor is not in the scene open when it plays plays nothing, the rest plays. One undoable step.",
    input: z.object({ path: PATH, actorIds: ACTOR_IDS }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, actorIds }) => {
      const at = await edit(path, sequence => {
        shownScene(sequence, 'Binding')
        return bindActors(sequence, actorsOf(actorIds, sequence), newId)
      })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.unbind',
    title: 'actions.levelSequence.unbind',
    description:
      "Takes bindings out of a Level Sequence with all their tracks and keys. An actor the sequence carries itself (a spawnable) goes from everywhere with every actor it carries hung below it (a camera rig's camera), the camera cuts to them with them — unless an actor of the scene its tab shows answers to its id (an older file's, a scene copied), whose camera they then put on air; the cuts to an actor of the scene (a possessable) stay, as its camera does. One undoable step.",
    input: z.object({ path: PATH, bindingIds: z.array(z.string().min(1)).min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, bindingIds }) =>
      summary(await edit(path, sequence => unbind(sequence, bindingIds, shownActorIds(sequence)))),
  }),
  defineAction({
    name: 'levelSequence.addTrack',
    title: 'actions.levelSequence.addTrack',
    description: `Adds a track to an actor of the scene the sequence's tab shows (its working scene, open) or one the sequence carries, binding it first when it is not: a property — ${OWN_PROPERTIES.join(', ')} (active on particle effects: 1 activates, 0 deactivates — refused while the project switches the particles off, modules.list; spawned on a spawnable alone, not a Player binding: 1 in the world, 0 out of it; mountPosition on camera rails: where the mount stands along the rail, 0 at its first point to 1 at its last, by length, carrying the camera on it; armLength, armPitch and armYaw on camera cranes: the arm's length in metres, its tilt and its swing round the base in degrees, carrying the camera on its mount), or animation on a model actor (a Skeletal Animation track, one lane, sections added by levelSequence.addAnimation) — or, given target and field instead, a field track keying that engine setting of the actor (levelSequence.fields lists them: a light's intensity is { target: "light", field: "intensity" }, a mesh's material colour { target: "material", field: "color" }, a camera's field of view { target: "camera", field: "fov" }, its own vignette { target: "post", field: "vignette" }). An actor has one track per property and per field. One undoable step.`,
    input: z.object({
      path: PATH,
      actorId: z.string().min(1),
      property: z.union([OwnProperty, z.literal('animation')]).optional(),
      target: FieldTarget.optional().describe('A field track: the engine object it keys'),
      field: z.string().min(1).optional().describe("A field track: the engine field's name"),
    }),
    risk: 'edit',
    unavailable: noProject,
    // No new track of a module the project switched off; one a sequence holds stays.
    module: ({ property, target, field }) => [
      moduleOfTrack(target && field ? { target, field } : property),
    ],
    run: async ({ path, actorId, property, target, field }) => {
      const named = target !== undefined || field !== undefined
      if (named === (property !== undefined))
        throw new Error('Give a property, or a target and a field: one track at a time')
      if (named && (target === undefined || field === undefined))
        throw new Error('A field track names both its target and its field')
      const name = target && field ? { target, field } : property
      if (name && name !== 'animation') await readFor([name])
      const at = await edit(path, sequence => {
        if (!name || name === 'animation') return trackFor(sequence, actorId).sequence
        const [actor] = actorsOf([actorId], sequence)
        if (!actor) throw new Error(`No actor ${actorId} to add a track to`)
        const { kind } = trackOf(sequence, actor, name)
        return ensureTrack(sequence, actor, kind, newId).sequence
      })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.removeTrack',
    title: 'actions.levelSequence.removeTrack',
    description:
      "Removes tracks (and their keys) from a Level Sequence — a Skeletal Animation track (its trackId) with its lanes and sections. A track of a module the project switches off (modules.list: a camera's aperture or focus while the effects are, an effect's Active track while the particles are) is kept as it is, and refused here. One undoable step.",
    input: z.object({ path: PATH, trackIds: z.array(z.string().min(1)).min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, trackIds }) =>
      summary(
        await edit(path, sequence => {
          refuseTracksOff(sequence, trackIds)
          return removeTracks(sequence, trackIds)
        }),
      ),
  }),
  defineAction({
    name: 'levelSequence.addKey',
    title: 'actions.levelSequence.addKey',
    description: `« Add key » (S): keys actors at a time from what they show now in the viewport (or the values given), binding them and adding the track first when needed. A key already at that time takes the new value. property: ${OWN_PROPERTIES.join(', ')}, or an engine field { target, field } (levelSequence.fields lists them); default transform; properties keys several at once (every track of a binding, say). values (with one property): one number per channel (transform: x, y, z location, rotation in degrees, scale; a field: its value in its unit, colours r, g, b from 0 to 1, bools and visible 0 or 1, an enum the name of one of its options — or its rank —), within the field's bounds; a null leaves that channel unkeyed. A field the engine works out with nothing given takes its default. New keys are cubic with auto tangents (bools, options and visibility hold), unless interpolation says otherwise. The keys it made are then the ones picked in the Sequence editor — keepPicks aside: Auto Key's way, the pick stays as it is, what of it still names something. One undoable step.`,
    input: z.object({
      path: PATH,
      actorIds: KEYED_IDS,
      property: TrackName.default('transform'),
      properties: z.array(TrackName).min(1).optional(),
      time: SECONDS.optional().describe('Seconds. Default: the playhead'),
      values: z.array(KEY_VALUE).optional(),
      interpolation: Interpolation.optional(),
      keepPicks: z
        .boolean()
        .optional()
        .describe(
          "Auto Key's keying, a drag of the handles: the Sequence editor's pick is left as it is — what of it still names something —, where by default the keys made become it",
        ),
    }),
    risk: 'edit',
    unavailable: noProject,
    module: ({ property, properties }) => (properties ?? [property]).map(moduleOfTrack),
    run: async input => {
      const { path, actorIds, property, properties, time, values, interpolation, keepPicks } = input
      const at = await family.target(path)
      const names = properties ?? [property]
      // A camera's lens it names none of is keyed off the film camera (`currentValues`).
      const [schema] = await Promise.all([readFor(names), filmCameraIn()])
      if (keepPicks) keepLivePicks(at, valueOf(at))
      const picked = new Set<string>()
      await edit(at, sequence => {
        const when = framedOr(sequence, time, sequenceEditorViewOf(at).playhead)
        let next = sequence
        picked.clear()
        for (const actor of actorsOf(actorIds, sequence, pickedSpawnOf(at)))
          for (const name of names) {
            const { kind, field } = trackOf(sequence, actor, name)
            const given = properties || !values ? undefined : keyValuesOf(schema, kind, values)
            const now =
              given ?? keyed(currentValues(kind, actor, shownObject(sequence, actor.id)), field)
            const made = ensureTrack(next, actor, kind, newId)
            next = setKeys(made.sequence, made.trackId, when, now, interpolation)
            // A key made, by setKeys' own rule: the same values as the key there held still are.
            const track = trackById(next, made.trackId)?.track
            if (track && setsKeys(track, now)) picked.add(keyRef(made.trackId, when))
          }
        return next
      })
      // What it made is what is picked, as a cut or an event added is; Auto Key's leaves the pick.
      if (!keepPicks && picked.size > 0) patchSequenceEditorView(at, { selected: [...picked] })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.removeKeys',
    title: 'actions.levelSequence.removeKeys',
    description:
      "Removes keys (every channel's key of the track at that time). A track of a module the project switches off (modules.list: a camera's aperture or focus while the effects are, an effect's Active track while the particles are) is kept as it is, and refused here. One undoable step.",
    input: z.object({ path: PATH, keys: KEY_REFS }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, keys }) => {
      const at = await family.target(path)
      await edit(at, sequence => removeKeys(sequence, keysOf(at, sequence, keys)))
      patchSequenceEditorView(at, { selected: [] })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.moveKeys',
    title: 'actions.levelSequence.moveKeys',
    description:
      "Moves keys by a number of seconds (negative earlier, never before 0); a key landing on another replaces it. A key given a channel moves alone, as the Curve Editor moves one curve's key; without one, every channel's key of the track at that time moves, as a diamond of the Sequence editor's band. A track of a module the project switches off (modules.list: a camera's aperture or focus while the effects are, an effect's Active track while the particles are) is kept as it is, and refused here. One undoable step; the moved keys stay picked. A move that leaves every key where it stands — by 0, by less than half a frame for keys on the frames, earlier than 0 s for keys at 0 — is refused, saying so: nothing changes, no step is made.",
    input: z.object({
      path: PATH,
      keys: CHANNEL_KEY_REFS,
      by: z
        .number()
        .describe(
          'Seconds. Keys all on the frames move by whole frames (the step rounded); with one off them (keyed at a head between two frames), every key moves by the very step, so the one moved by its distance to a frame lands on it. The keys keep their spacing',
        ),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, keys, by }) => {
      const within = editContext()
      const at = await family.target(path)
      let moved: KeyAt[] = []
      const delta = secondsToUs(by)
      const move = (sequence: Sequence) => {
        const refs = keysOf(at, sequence, keys)
        const step = moveStep(refs, delta, sequence.fps)
        moved = refs.map(ref => ({ ...ref, time: Math.max(0, ref.time + step) }))
        // Refused as a call naming no key is: an answer that moved nothing reads as a move.
        if (moved.every((ref, index) => ref.time === refs[index]?.time))
          throw new Error(
            `Moving these keys by ${by} s leaves them where they are: keys all on the frames move by whole frames (${usToSeconds(frameDuration(sequence.fps))} s each), and none goes before 0 s. Nothing moved`,
          )
        return moveKeys(sequence, refs, delta)
      }
      await within(() => edit(at, move))
      patchSequenceEditorView(at, { selected: keyPicks(moved) })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.editKeys',
    title: 'actions.levelSequence.editKeys',
    description:
      "Sets keys' interpolation (cubic, linear, constant), tangent mode (auto, smartAuto, user, break), slopes (arrive, leave, value per second: setting one turns an auto key to user), weights (weightMode, arriveWeight, leaveWeight) or value, on every channel of the track or on one (channel: 0 for x / r). A channel given is every key asked's own: with keys given, it names that channel's key at each time, refused when that channel holds no key there; with the picks, an instant whose channel holds no key is left as it is. Bool, enum and visibility keys always hold; an enum key's value is the rank of its option in its track's options (0 to their count less one), a bool field's 0 or 1: another is refused. A track of a module the project switches off (modules.list: a camera's aperture or focus while the effects are, an effect's Active track while the particles are) is kept as it is, and refused here. One undoable step.",
    input: z.object({
      path: PATH,
      keys: KEY_REFS,
      interpolation: Interpolation.optional(),
      tangentMode: TangentMode.optional(),
      arrive: z.number().optional(),
      leave: z.number().optional(),
      value: z.number().optional(),
      weightMode: WeightMode.optional().describe(
        'Which tangents carry a weight of their own (the length of their handle): none, arrive, leave, both',
      ),
      arriveWeight: z.number().min(0).optional().describe('Length of the arriving handle'),
      leaveWeight: z.number().min(0).optional().describe('Length of the leaving handle'),
      channel: z.number().int().min(0).optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, keys, ...change }) => {
      const within = editContext()
      const at = await family.target(path)
      // The keys asked, read on the channel edited when one is: another channel's key is no key.
      const asked = keys?.map(key =>
        change.channel === undefined ? key : { ...key, channel: change.channel },
      )
      // The engine's rule of a field read where it can be: a track's own type and options hold
      // without it.
      const schema = change.value === undefined ? null : await orElse(loadEngineSchema(), null)
      const edited = (sequence: Sequence) => {
        const refs = keysOf(at, sequence, asked)
        checkKeyValue(schema, sequence, refs, change.value)
        return editKeys(sequence, refs, change)
      }
      await within(() => edit(at, edited))
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.trackSettings',
    title: 'actions.levelSequence.trackSettings',
    description:
      "Sets what a track does at the end — completion: keep holds its last frame, restore gives back what it found (absent: the game keeps, the editor's preview restores; a Skeletal Animation track restores by default) — and, on a property track, what its channels give before their first key and after their last (preInfinity, postInfinity: constant, linear, cycle, cycleWithOffset, oscillate, none). A track of a module the project switches off (modules.list: a camera's aperture or focus while the effects are, an effect's Active track while the particles are) is kept as it is, and refused here. One undoable step.",
    input: z.object({
      path: PATH,
      trackId: z.string().min(1),
      completion: Completion.optional(),
      preInfinity: Extrapolation.optional(),
      postInfinity: Extrapolation.optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, trackId, ...change }) =>
      summary(
        await edit(path, sequence => {
          refuseTracksOff(sequence, [trackId])
          return setTrackSettings(sequence, trackId, change)
        }),
      ),
  }),
  defineAction({
    name: 'levelSequence.addCut',
    title: 'actions.levelSequence.addCut',
    description:
      'Puts a camera on air from a time (the Camera Cuts track): until the next cut, or the end of the range, unless duration says; the cut it falls in ends there. The game is seen through it while it lasts. cameraId: a camera of the scene the sequence’s tab shows (its working scene, open) or one the sequence carries; default the camera selected in that scene — none while its tab shows its own stage —, else the camera of the sequence’s own picked (levelSequence.selectSpawn). With none given, selected or picked, the sequence makes a camera of its own — a spawnable, in no scene file, built when it plays —, standing where the view the actions reach looks from (the sequence’s tab’s view when it is in front) and looking where it looks, and puts it on air: as levelSequence.spawn makes one. One undoable step of the sequence; the scene is left as it is. Returns the sequence, cutId, cameraId and spawned (whether the camera was made for it).',
    input: z.object({
      path: PATH,
      cameraId: z
        .string()
        .min(1)
        .optional()
        .describe(
          "A camera actor id or name, of the scene the sequence's tab shows or carried by the sequence. Default: the camera selected in that scene, else the camera of the sequence's own picked, else a new camera of the sequence",
        ),
      start: SECONDS.optional().describe('Seconds. Default: the playhead'),
      duration: z.number().positive().optional().describe('Seconds'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, cameraId, start, duration }) => {
      const at = await family.target(path)
      const id = newId()
      // A spawned camera is cut to as a camera of the scene is, as cinematic cameras are.
      const held = valueOf(at)
      const picked = pickedSpawnOf(at)
      const asked = cameraId
        ? actorsOf([cameraId], held)[0]
        : (selectedCamera(actedScene(held.levelId)) ?? (picked?.kind === 'camera' ? picked : null))
      if (cameraId && asked?.kind !== 'camera')
        throw new Error(`${asked?.name ?? cameraId} is not a camera: a camera cut needs one`)
      const camera = asked ?? ownActors(held, { kind: 'camera' })[0]
      const made = asked ? null : camera
      await edit(at, sequence =>
        addCut(made ? carryActors(sequence, [made], newId) : sequence, {
          id,
          cameraId: camera.id,
          start: framedOr(sequence, start, sequenceEditorViewOf(at).playhead),
          ...(duration ? { duration: timeOf(sequence, duration) } : {}),
        }),
      )
      patchSequenceEditorView(at, { selected: [clipRef('cut', id)] })
      return { ...summary(at), cutId: id, cameraId: camera.id, spawned: made !== null }
    },
  }),
  defineAction({
    name: 'levelSequence.editCut',
    title: 'actions.levelSequence.editCut',
    description:
      "Moves, trims or changes the camera of a camera cut, or how the view blends into it and out of it (its section's Ease In and Ease Out): easeIn, the seconds from its start over which the view blends into it from the camera on air before — the shot ending as it starts, else the camera the game shows (the player's, or the shot of a sequence playing under this one); easeOut, the seconds before its end over which it blends back to the camera the game shows, where no shot starts as it ends (one that does takes over by its own easeIn). Each is held to the cut's length, and as it plays the easeOut to what the easeIn leaves of it; 0, the default, is a hard cut. blend says how they go: cubic (the default, slow at both ends), linear, easeIn (slow away), easeOut (slow in), easeInOut. The engine's camera cut track cuts at once: the blend is the editor's, the same in play mode, in the exported game and in its tab's view while that looks through the cuts. The cut stays between its neighbours. Times in seconds. One undoable step.",
    input: z.object({
      path: PATH,
      cutId: z.string().min(1),
      cameraId: z.string().min(1).optional(),
      start: SECONDS.optional(),
      duration: z.number().positive().optional(),
      easeIn: SECONDS.optional().describe(
        'Seconds from its start the view blends into it over, from the camera on air before; 0 cuts at once',
      ),
      easeOut: SECONDS.optional().describe(
        "Seconds before its end the view blends back to the game's camera over, where no shot starts as it ends; 0 cuts at once",
      ),
      blend: CutBlend.optional().describe(
        'How its eases go from one camera to the other: cubic (the default), linear, easeIn, easeOut, easeInOut',
      ),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, cutId, cameraId, start, duration, easeIn, easeOut, blend }) => {
      const at = await edit(path, sequence => {
        const camera = cameraId ? actorsOf([cameraId], sequence)[0] : undefined
        if (camera && camera.kind !== 'camera') throw new Error(`${camera.name} is not a camera`)
        return editCut(sequence, cutId, {
          ...(camera ? { cameraId: camera.id } : {}),
          ...(start === undefined ? {} : { start: timeOf(sequence, start) }),
          ...(duration === undefined ? {} : { duration: timeOf(sequence, duration) }),
          ...defined({ easeIn: usIf(easeIn), easeOut: usIf(easeOut), blend }),
        })
      })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.removeCut',
    title: 'actions.levelSequence.removeCut',
    description: 'Removes camera cuts. One undoable step.',
    input: z.object({ path: PATH, cutIds: z.array(z.string().min(1)).min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, cutIds }) =>
      summary(await edit(path, sequence => removeCuts(sequence, cutIds))),
  }),
  defineAction({
    name: 'levelSequence.addEvent',
    title: 'actions.levelSequence.addEvent',
    description:
      'Adds an event key (the event track): when the playing head passes it, the game puts name on its bus with payload — a script hears it with game.on(name, data => …) — and does what then says (open a scene, play a sequence). One undoable step.',
    input: z.object({
      path: PATH,
      name: z.string().min(1).describe('The message scripts listen for, e.g. "OpenDoor"'),
      time: SECONDS.optional().describe('Seconds. Default: the playhead'),
      payload: PAYLOAD.optional(),
      ...EVENT_FIELDS,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, name, time, payload, ...fields }) => {
      const at = await family.target(path)
      const id = newId()
      await edit(at, sequence => {
        const when = framedOr(sequence, time, sequenceEditorViewOf(at).playhead)
        return putEvent(sequence, {
          id,
          name,
          at: when,
          ...(payload ? { payload } : {}),
          ...eventExtras(sequence, fields, when),
        })
      })
      patchSequenceEditorView(at, { selected: [clipRef('event', id)] })
      return { ...summary(at), eventId: id }
    },
  }),
  defineAction({
    name: 'levelSequence.editEvent',
    title: 'actions.levelSequence.editEvent',
    description:
      'Renames, moves (seconds), changes the payload of an event, makes it a repeater (until: told at every frame up to that second), sets whether it fires playing forwards or backwards, or what the game does then (then: open a scene or play a sequence; null, nothing). One undoable step.',
    input: z.object({
      path: PATH,
      eventId: z.string().min(1),
      name: z.string().min(1).optional(),
      time: SECONDS.optional(),
      payload: PAYLOAD.optional(),
      ...EVENT_FIELDS,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, eventId, name, time, payload, ...fields }) => {
      const at = await edit(path, sequence => {
        const event = sequence.events.find(one => one.id === eventId)
        if (!event) throw new Error(`No event ${eventId} in this sequence`)
        const when = framedOr(sequence, time, event.at)
        return putEvent(
          sequence,
          {
            ...event,
            name: name ?? event.name,
            at: when,
            ...(payload ? { payload } : {}),
            ...eventExtras(sequence, fields, when, event),
          },
          // An end the edit gives stays where it was given; else it goes with the start.
          fields.until === undefined,
        )
      })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.removeEvent',
    title: 'actions.levelSequence.removeEvent',
    description: 'Removes events. One undoable step.',
    input: z.object({ path: PATH, eventIds: z.array(z.string().min(1)).min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, eventIds }) =>
      summary(await edit(path, sequence => removeEvents(sequence, eventIds))),
  }),
  ...AUDIO_CLIP_ACTIONS,
  ...ANIMATION_ACTIONS,
  defineAction({
    name: 'levelSequence.deletePicked',
    title: 'actions.levelSequence.deletePicked',
    description:
      "Delete: removes what is picked on the band — keys, camera cuts, events, sounds, sub-sequences, animation sections — as one undoable step; with nothing picked there, the actor of the sequence's own picked (levelSequence.selectSpawn), its binding, its tracks, what it carries hung below it and the camera cuts to them with it, as levelSequence.unbind takes a binding out.",
    input: z.object({ path: PATH }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path }) => {
      const at = await family.target(path)
      // What it still holds: a pick an undo left naming nothing would take Delete's press.
      const picked = bandPicksIn(at, valueOf(at))
      if (picked.length === 0) return summary(await unbindPickedSpawn(at))
      await edit(at, sequence => {
        const keys = picked.flatMap(id => keyRefParts(id) ?? [])
        const withoutCuts = removeCuts(removeKeys(sequence, keys), pickedIds(picked, 'cut'))
        const withoutSounds = removeAudio(
          removeEvents(withoutCuts, pickedIds(picked, 'event')),
          pickedIds(picked, 'audio'),
        )
        return removeSections(
          removeSubs(withoutSounds, pickedIds(picked, 'sub')),
          pickedIds(picked, 'anim'),
        )
      })
      patchSequenceEditorView(at, { selected: [] })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.addSub',
    title: 'actions.levelSequence.addSub',
    description:
      "Plays another Level Sequence of the project inside this one (the Subsequences and Shots tracks): from time for duration seconds (default its whole playback range), offset seconds into it. Its tracks, camera cuts, events and sounds play with this sequence's; this one's own win where both key the same channel or both have a cut on air, unless its bias is higher (levelSequence.editSub). A spawnable it carries stands in the world during its section alone. Whatever scene it works with: a binding of it whose actor is not in the scene open plays nothing, the rest plays. Refused when it would end up playing itself. One undoable step.",
    input: z.object({
      path: PATH,
      sequence: z.string().min(1).describe('The sub-sequence, e.g. "Sequences/Shot1.seq.json"'),
      time: SECONDS.optional().describe('Seconds. Default: the playhead'),
      offset: SECONDS.optional().describe('Seconds into the sub-sequence. Default: 0'),
      duration: z.number().positive().optional().describe('Seconds. Default: to its end'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, sequence: subPath, time, offset, duration }) => {
      const at = await family.target(path)
      const inner = (await sequenceDocuments.ensure(subPath)).value
      if (await nestsIn(subPath, at))
        throw new Error(`${subPath} plays ${at} already: it cannot play inside it`)
      const id = newId()
      await edit(at, sequence => {
        const into = secondsToUs(offset ?? 0)
        const length = inner.end - inner.start
        if (into >= length)
          throw new Error(`${subPath} lasts ${usToSeconds(length)} s: offset is past its end`)
        return putSub(sequence, {
          id,
          path: subPath,
          start: framedOr(sequence, time, sequenceEditorViewOf(at).playhead),
          offset: into,
          duration: framedOr(sequence, duration, length - into),
        })
      })
      patchSequenceEditorView(at, { selected: [clipRef('sub', id)] })
      return { ...summary(at), subId: id }
    },
  }),
  defineAction({
    name: 'levelSequence.editSub',
    title: 'actions.levelSequence.editSub',
    description:
      "Moves (time) or trims (offset, duration, in seconds) a sub-sequence of the sequence, or sets its bias, the reference's Hierarchical Bias: where it and this sequence, or another section on air with it, key the same channel or both have a camera cut on air, the higher bias wins — this sequence's own tracks at 0, a section nested in it at its bias plus this one's. At a tie this sequence's own win, then the section starting later. One undoable step.",
    input: z.object({
      path: PATH,
      subId: z.string().min(1),
      time: SECONDS.optional(),
      offset: SECONDS.optional(),
      duration: z.number().positive().optional(),
      bias: SequenceSub.shape.bias.describe(
        'A whole number, below 0 too: above 0 it wins over this sequence where both speak, at 0 (the default) this sequence wins, and of two sections on air together the higher wins',
      ),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, subId, time, offset, duration, bias }) => {
      const at = await edit(path, sequence => {
        const found = sequence.subs.find(one => one.id === subId)
        if (!found) throw new Error(`No sub-sequence ${subId} in this sequence`)
        // A bias of 0 is the default: written as none, as older files hold it.
        const { bias: was, ...sub } = found
        const held = bias ?? was ?? 0
        return putSub(sequence, {
          ...sub,
          start: framedOr(sequence, time, sub.start),
          // Into the shot, as `addSub` takes it: an offset is not on this sequence's frames.
          offset: usOr(offset, sub.offset),
          duration: framedOr(sequence, duration, sub.duration),
          ...(held === 0 ? {} : { bias: held }),
        })
      })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.removeSubs',
    title: 'actions.levelSequence.removeSubs',
    description:
      'Takes sub-sequences out of the sequence (their files stay in the project). One undoable step.',
    input: z.object({ path: PATH, subIds: z.array(z.string().min(1)).min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, subIds }) =>
      summary(await edit(path, sequence => removeSubs(sequence, subIds))),
  }),
  defineAction({
    name: 'levelSequence.enterSub',
    title: 'actions.levelSequence.enterSub',
    description:
      "Goes down into a sub-sequence of the sequence the Sequence editor shows (one of its Subsequences or Shots, by its id: levelSequence.get lists sequence.subs), as « Go into the subsequence » in Details and a double-click on its section do: it takes that one's place in its tab and the Sequence editor, whose breadcrumb grows by it (« Master › Shot »: trail in levelSequence.get, sequenceEditor.trail in editor.state). Asks nothing: the one left stays held with its unsaved work. The way back up is files.open of a sequence on the trail, as a crumb does, asking nothing either. The trail's unsaved work — every sequence it went into — is settled together when it ends: the sequence's tab closed, a sequence opened that is not on it, the level's tab closed, another scene opened. Returns path and trail.",
    input: z.object({
      subId: z.string().min(1).describe('The sub-sequence, by its id in the sequence shown'),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ subId }) => {
      const at = await family.target(undefined, false)
      const sub = valueOf(at).subs.find(one => one.id === subId)
      if (!sub) throw new Error(`No sub-sequence ${subId} in ${at} (levelSequence.get lists them)`)
      // Read first: a sub-sequence whose file is gone is refused, never shown broken.
      const into = await family.target(sub.path, false)
      enterSequence(into)
      return { path: into, trail: sequenceEditorTrail().trail }
    },
  }),
  defineAction({
    name: 'levelSequence.spawnable',
    title: 'actions.levelSequence.spawnable',
    description: `« Convert to Spawnable » (spawn: true): the bound actor leaves the scene the sequence's tab shows and the sequence carries it, building it when it plays and taking it away when it stops — in the preview, play mode and the exported game. spawn: false (« Convert to Possessable ») puts it back in that scene. Either way the actor takes a fresh id, which its binding and the camera cuts to it follow (levelSequence.get lists it): what the sequence carries never shares an id with an actor of a scene, whichever of the two steps is undone. The scene's own document is written, whatever tab is edited (a model's, an avatar's). Refused while its tab shows its own stage (no working scene, or one not open): open its working scene (level.open) or link it to the open scene (levelSequence.link) first. Two undoable steps: one in the sequence, one in the scene. A family goes whole, its actors hung as they were: an actor takes every actor hung below it along — into the sequence, each bound (with a transform track) where it was not; back into the scene, each the sequence carries hung below it —, and one hung under an actor that stays behind is refused (convert that one). Refused for what only a scene holds: ${SCENE_ONLY_WORDS}.`,
    input: z.object({
      path: PATH,
      bindingIds: z.array(z.string().min(1)).min(1),
      spawn: z.boolean().default(true),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, bindingIds, spawn }) => {
      const at = await family.target(path)
      const sequence = valueOf(at)
      // The scene the actors leave or come back to: the one its tab shows, written as itself.
      const { level } = shownScene(
        sequence,
        spawn ? 'Convert to Spawnable' : 'Convert to Possessable',
      )
      const bindings = bindingIds.map(id => {
        const binding = sequence.bindings.find(one => one.id === id)
        if (!binding) throw new Error(`No binding ${id} in this sequence`)
        return binding
      })
      if (spawn) {
        const byId = actorsById(level)
        const asked = bindings.flatMap(binding => {
          if (binding.spawn) return []
          const actor = byId.get(binding.actorId)
          if (!actor)
            throw new Error(`${binding.name} is not in the scene the sequence's tab shows`)
          return [actor]
        })
        // Each with the actors hung below it, its family kept whole: none left hanging on nothing.
        const actors = convertedFamily(
          level,
          sequence,
          asked.map(actor => actor.id),
          true,
        )
        const ids = actors.map(actor => actor.id)
        const refused = spawnableRefusal(actors, true)
        if (refused?.why === 'hangs')
          throw new Error(
            `${refused.actor.name} hangs under ${byId.get(refused.parentId)?.name ?? refused.parentId}, which stays in the scene: unparent it, or convert that one with it`,
          )
        if (refused) refuseSceneOnly(refused.actor.kind)
        // Under fresh ids: what the sequence carries never shares one with an actor of a scene,
        // whichever of the two steps one ⌘Z takes back.
        const { actors: own, fresh } = freshCopies(actors)
        await edit(at, held =>
          spawnActors(renameActors(bindActors(held, actors, newId), fresh), own),
        )
        editLevelDocument(
          SCENE_DOCUMENT,
          `sequenceEditor:spawn:${at}`,
          current => removeActors(current, ids),
          false,
        )
      } else {
        const asked = bindings.flatMap(binding => (binding.spawn ? [binding.spawn] : []))
        // Each with what it carries hung below it; one hung under another it keeps is refused.
        const actors = convertedFamily(
          level,
          sequence,
          asked.map(actor => actor.id),
          false,
        )
        const refused = spawnableRefusal(actors, false)
        if (refused?.why === 'hangs')
          throw new Error(
            `${refused.actor.name} hangs under ${carried(sequence, refused.parentId).name}, an actor this sequence carries: convert it with the one it hangs under`,
          )
        const { actors: placed, fresh } = freshCopies(actors)
        editLevelDocument(
          SCENE_DOCUMENT,
          `sequenceEditor:possess:${at}`,
          current => addActors(current, placed),
          false,
        )
        await edit(at, held =>
          renameActors(
            possessActors(
              held,
              actors.map(actor => actor.id),
            ),
            fresh,
          ),
        )
      }
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.playerBinding',
    title: 'actions.levelSequence.playerBinding',
    description:
      "Makes bindings the player's avatar (player: true) or gives them back to the actor they name (false). A Player binding drives, wherever the sequence plays, the avatar the player plays — on foot the Player Start the game began at, its model taking the Skeletal Animation track; the vehicle or aircraft driven — whatever its actor id; the Sequence editor previews it on the actor it names. With no avatar its tracks play nothing. The scene is left as it is: a possessable keeps its actor there, and a spawnable stays one, its stand-in built by the Sequence editor's preview alone — the game builds none, the avatar taking its place. One undoable step of the sequence.",
    input: z.object({
      path: PATH,
      bindingIds: z.array(z.string().min(1)).min(1),
      player: z.boolean().default(true),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, bindingIds, player }) => {
      const at = await family.target(path)
      const held = valueOf(at)
      const unknown = bindingIds.find(id => !held.bindings.some(binding => binding.id === id))
      if (unknown) throw new Error(`No binding ${unknown} in this sequence`)
      await edit(at, sequence => markPlayer(sequence, bindingIds, player))
      return summary(at)
    },
  }),
]

/**
 * A camera binding's aim part — held, with the fields asked over it —, null to take it off; the
 * binding it aims at is asked the first time.
 */
function aimPart<T extends { bindingId: string }>(
  name: string,
  held: T | undefined,
  asked: Partial<T> | null,
): T | null {
  if (asked === null) return null
  const part = { ...held, ...defined(asked) }
  if (!part.bindingId)
    throw new Error(`${name} names the binding it aims at (bindingId) the first time it is set`)
  // `as`: `bindingId` is checked just above; every other field is the part's own, held or asked.
  return part as T
}

/** Refused unless `binding` is of a camera: of the scene its tab shows, or one it carries. */
function refuseNoCamera(sequence: Sequence, binding: SequenceBinding): void {
  const kind =
    binding.spawn?.kind ??
    actedScene(sequence.levelId)?.level.actors.find(actor => actor.id === binding.actorId)?.kind
  if (kind === 'camera') return
  throw new Error(
    kind
      ? `${binding.name} is no camera: only a camera's binding looks at, follows or focuses on another`
      : `${binding.name} is not in the scene the sequence's tab shows, nor carried by it: ${STAGE_SHOWN}`,
  )
}

/** What `levelSequence.aim` asks of a part: each field it gives, null to take the part off. */
const LOOK_AT_ASKED = CameraLookAt.partial().nullable().optional()
const FOLLOW_ASKED = CameraFollow.partial().nullable().optional()
const FOCUS_ON_ASKED = CameraFocusOn.partial().nullable().optional()

const AIM_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'levelSequence.aim',
    title: 'actions.levelSequence.aim',
    description:
      "Aims a camera binding of a Level Sequence at another of its bindings, as the reference's film camera tracks an actor and its attach follows one — an enemy that moves, the Player binding (the player's avatar in the game, its stand-in in the Sequence editor). lookAt keeps the target in frame, every frame after the tracks are written, the keyed rotation overridden: bindingId the target, offset the point looked at in metres in the target's own frame (turning with it, never scaled: [0, 1.6, 0] a standing figure's head; absent, its origin), speed how fast the view turns to it (each frame speed × the frame's seconds of the way, all of it at most; absent or 0, at once). follow keeps the camera at the target's place plus offset, in the world's axes (it never turns with the target), a location its transform track keys added, read relative to the target as an attach reads its keys. focusOn keeps the target in focus while the camera is the view, as the reference's tracking focus: bindingId the target, offset the point kept in focus in its own frame; whatever focus method its lens names (cine.focusMethod), with its own lens and smoothing (level.updateActor), the camera the engine's film camera, its distance measured along the view at each frame, a target that plays nothing (out of the world, a Player binding with no avatar) keeping the last distance — an orthographic camera has no lens and focuses nothing. A target whose actor plays nothing (not in the scene, a Player binding with no avatar) leaves the camera as keyed. The fields given change, the others are kept; bindingId is needed the first time; null takes the part off. Seen in play mode, the exported game, and the Sequence editor's view while it looks through the cuts. The camera is of the scene its tab shows or one the sequence carries. focusOn, the camera's depth of field, is refused while the project switches the effects module off. One undoable step of the sequence.",
    input: z.object({
      path: PATH,
      bindingId: z
        .string()
        .min(1)
        .describe('The camera binding aimed, by id (levelSequence.get lists them)'),
      lookAt: LOOK_AT_ASKED.describe(
        'Where it looks: { bindingId, offset?, speed? }, the fields given changed; null takes it off',
      ),
      follow: FOLLOW_ASKED.describe(
        'Where it stands: { bindingId, offset? }, the fields given changed; null takes it off',
      ),
      focusOn: FOCUS_ON_ASKED.describe(
        'What it keeps in focus: { bindingId, offset? }, the fields given changed; null takes it off',
      ),
    }),
    risk: 'edit',
    unavailable: noProject,
    // A focus set or taken off: the camera's depth of field, the effects' (`moduleOfLens`).
    module: ({ focusOn }) => [focusOn === undefined ? undefined : moduleOfLens('focusActor')],
    run: async ({ path, bindingId, lookAt, follow, focusOn }) => {
      if (lookAt === undefined && follow === undefined && focusOn === undefined)
        throw new Error('Nothing to aim: give lookAt, follow, focusOn or several')
      const at = await edit(path, sequence => {
        const binding = sequence.bindings.find(one => one.id === bindingId)
        if (!binding)
          throw new Error(`No binding ${bindingId} in this sequence: levelSequence.get lists them`)
        if (lookAt || follow || focusOn) refuseNoCamera(sequence, binding)
        return aimCamera(sequence, bindingId, {
          ...(lookAt === undefined ? {} : { lookAt: aimPart('lookAt', binding.lookAt, lookAt) }),
          ...(follow === undefined ? {} : { follow: aimPart('follow', binding.follow, follow) }),
          ...(focusOn === undefined
            ? {}
            : { focusOn: aimPart('focusOn', binding.focusOn, focusOn) }),
        })
      })
      return summary(at)
    },
  }),
]

/**
 * The actor of its own the sequence `path` has picked taken out of it, its binding and the cuts to
 * it with it, as `levelSequence.unbind` takes one; refused when none is picked. Answers the path.
 */
async function unbindPickedSpawn(path: string): Promise<string> {
  const spawn = pickedSpawnOf(path)
  if (!spawn)
    throw new Error(
      "Nothing is picked on the band, nor an actor of the sequence's own (levelSequence.selectSpawn)",
    )
  const at = await edit(path, sequence =>
    unbind(
      sequence,
      sequence.bindings.flatMap(binding => (binding.spawn?.id === spawn.id ? [binding.id] : [])),
      shownActorIds(sequence),
    ),
  )
  patchSequenceEditorView(at, { spawnPicked: null })
  return at
}

/** Whether `outer` plays inside `inner`, at any depth: what would make a sequence play itself. */
async function nestsIn(inner: string, outer: string): Promise<boolean> {
  const seen = new Set<string>()
  const queue = [inner]
  while (queue.length > 0) {
    const path = queue.shift() ?? ''
    if (path === outer) return true
    if (seen.has(path)) continue
    seen.add(path)
    const read = await orElse(sequenceDocuments.ensure(path), null)
    for (const sub of read?.value.subs ?? []) queue.push(sub.path)
  }
  return false
}

/** How long a sound of the project lasts, decoded where the page can; refused when it cannot be. */
async function soundLength(sound: string): Promise<Us> {
  const entry = await projectFs().stat(sound)
  if (entry?.kind !== 'file') throw new Error(`No sound at ${sound} (files.list shows the project)`)
  // Through the page's one cache, by the URL the preview plays it from: decoded once for both.
  const url = await editorAssets.url(sound)
  return secondsToUs(await soundDuration(url, () => projectFs().read(sound)))
}

const SEEK_TO = z
  .enum(['start', 'end', 'previousFrame', 'nextFrame', 'previousKey', 'nextKey'])
  .describe("Where the head goes: the range's ends, one frame, or the nearest key time")

/** Where `to` sends the head from `head`. */
function soughtTime(sequence: Sequence, head: Us, to: z.infer<typeof SEEK_TO>): Us {
  const frame = frameDuration(sequence.fps)
  switch (to) {
    case 'start':
      return sequence.start
    case 'end':
      return sequence.end
    case 'previousFrame':
      return head - frame
    case 'nextFrame':
      return head + frame
    case 'previousKey':
      return (
        keyTimes(sequence)
          .filter(time => time < head)
          .at(-1) ?? head
      )
    case 'nextKey':
      return keyTimes(sequence).find(time => time > head) ?? head
  }
}

/** Why `path` is not in the Sequence editor, and how it comes there. */
function unshownSaid(path: string): string {
  const shown = shownSequence()
  // As held, if read: the reason is said whatever the Sequence editor has loaded.
  const subs = shown ? (sequenceDocuments.entryOf(shown)?.value.subs ?? []) : []
  const sub = subs.find(one => normalizePath(one.path) === path)
  const into = sub ? `, or go into it with levelSequence.enterSub { subId: "${sub.id}" }` : ''
  return `${path} is not shown in the Sequence editor: its trail holds unsaved work; files.open it with saveFirst or discardUnsaved${into}`
}

const VIEW_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'levelSequence.play',
    title: 'actions.levelSequence.play',
    description:
      "Plays or pauses a Level Sequence in the editor (Space): its tab comes forward and the Sequence editor comes up below it; the tab's view previews it — on its working scene's world while that scene is open, the actors it animates moving in the scene's own tab too, one scene; else on its own stage, where only what it carries plays —, a binding whose actor is not there playing nothing while the rest plays, looking through its camera cuts while they are locked (levelSequence.lockCameraCuts), once or round its playback range while the transport loops (levelSequence.loopPreview). It stops once its tab is hidden or the Sequence editor put away. Without playing, it toggles. Not an edit.",
    input: z.object({ path: PATH, playing: z.boolean().optional() }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, playing }) => {
      const at = await family.target(path)
      const next = playing ?? !sequenceEditorViewOf(at).playing
      // Played unseen it would sound with no Stop in reach — and, while a scene is open, stop the
      // one shown and start again on its own once shown.
      if (next && shownSequence() !== at) throw new Error(unshownSaid(at))
      if (next) showSequenceEditor()
      setPlaying(at, next)
      return {
        playing: sequenceEditorViewOf(at).playing,
        playhead: usToSeconds(sequenceEditorViewOf(at).playhead),
      }
    },
  }),
  defineAction({
    name: 'levelSequence.seek',
    title: 'actions.levelSequence.seek',
    description:
      'Moves the playhead of a Level Sequence, snapped to a frame and held in the playback range: to a time in seconds, or by `to` (start, end, previousFrame, nextFrame, previousKey, nextKey — the keys Up, ←, →, comma and period). The viewport shows that frame. Not an edit.',
    input: z.object({
      path: PATH,
      time: SECONDS.optional().describe('Seconds'),
      to: SEEK_TO.optional(),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, time, to }) => {
      const at = await family.target(path)
      const sequence = valueOf(at)
      const head = sequenceEditorViewOf(at).playhead
      if (time === undefined && !to) throw new Error('Pass time (seconds) or to')
      const wanted =
        time === undefined && to ? soughtTime(sequence, head, to) : secondsToUs(time ?? 0)
      const placed = scrubTo(at, wanted)
      return { playhead: usToSeconds(placed), cut: cutAt(sequence.cuts, placed) }
    },
  }),
  defineAction({
    name: 'levelSequence.selectKeys',
    title: 'actions.levelSequence.selectKeys',
    description:
      'Picks keys in the Sequence editor (what removeKeys, moveKeys and editKeys act on when given none). An empty list clears the pick; a key the sequence does not hold is refused, saying which, nothing picked, as is a key of a track of a module the project switches off (modules.list). Not an edit.',
    input: z.object({ path: PATH, keys: z.array(KEY_REF) }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, keys }) => {
      const at = await family.target(path)
      // Refused as the other actions refuse what names nothing: a pick no reader would take.
      const selected = keyPicks(keysAt(valueOf(at), keys))
      patchSequenceEditorView(at, { selected })
      return { selected: selected.length }
    },
  }),
  defineAction({
    name: 'levelSequence.selectSpawn',
    title: 'actions.levelSequence.selectSpawn',
    description:
      "Picks an actor a Level Sequence carries itself (a spawnable), as a click on it in the Outliner or in its tab's view does: Details then edits its fields (levelSequence.updateSpawn), its tab's view outlines it and holds it in the transform handles, a drag keying what it moved at the playhead while Auto Key is on (levelSequence.autoKey), moving its place at rest otherwise (levelSequence.updateSpawn's transform), and levelSequence.addKey and levelSequence.addCut take it unless told. While its tab shows the scene's world, the scene's selection is let go, the scene edited or behind a model's tab — and an actor of the scene picked later, or a click on nothing, lets it go in turn. null lets it go. Not an edit. Returns { picked }.",
    input: z.object({
      path: PATH,
      actorId: z.string().min(1).nullable().describe('The spawnable, by id or name; null for none'),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, actorId }) => {
      const at = await family.target(path)
      const picked = actorId === null ? null : carried(valueOf(at), actorId).id
      // Details shows one actor: the scene's selection goes where the tab shows the scene, edited
      // or waiting behind a model's tab — it would stand beside the pick once the tab comes forward.
      if (picked !== null && actedScene(valueOf(at).levelId)) unselectScene()
      patchSequenceEditorView(at, { spawnPicked: picked })
      return { picked }
    },
  }),
  defineAction({
    name: 'levelSequence.lockCameraCuts',
    title: 'actions.levelSequence.lockCameraCuts',
    description:
      "« Lock viewport to camera cuts », an option of the sequence's tab's view: while on, that view looks through the camera on air at the playhead, blended over a cut's eases as the game blends them (levelSequence.editCut) (it cannot be navigated meanwhile); off — the default —, through its own eye. The scene's own tab keeps its own eye either way. Kept for the visit. Without locked, it toggles. Not an edit.",
    input: z.object({ locked: z.boolean().optional().describe('Default: toggles') }),
    risk: 'read',
    run: ({ locked }) => {
      const next = locked ?? !useSequenceViewOptions.getState().lockCuts
      useSequenceViewOptions.setState({ lockCuts: next })
      return { locked: next }
    },
  }),
  defineAction({
    name: 'levelSequence.letterbox',
    title: 'actions.levelSequence.letterbox',
    description: `The letterbox, an option of the sequence's tab's view: black bars round the picture at aspect (width over height: 2.39 for a cinema scope, 1.78 for 16:9), what a screen of that shape shows of the view; off by default. The scene's own tab draws none. Kept for the visit. Without on, it toggles; an aspect given alone also turns it on. Not an edit. Returns { on, aspect }.`,
    input: z.object({
      on: z.boolean().optional().describe('Default: toggles, or on when an aspect is given'),
      aspect: z
        .number()
        .positive()
        .optional()
        .describe(
          `The picture's width over its height; the menu offers ${LETTERBOX_ASPECTS.map(one => one.toFixed(2)).join(', ')}`,
        ),
    }),
    risk: 'read',
    run: ({ on, aspect }) => {
      const held = useSequenceViewOptions.getState()
      const letterbox = on ?? (aspect === undefined ? !held.letterbox : true)
      const shape = aspect ?? held.aspect
      useSequenceViewOptions.setState({ letterbox, aspect: shape })
      return { on: letterbox, aspect: shape }
    },
  }),
  defineAction({
    name: 'levelSequence.safeFrames',
    title: 'actions.levelSequence.safeFrames',
    description: `The safe frames, an option of the sequence's tab's view: two frames over the picture — inside the letterbox when it is on —, action-safe at ${SAFE_FRAMES.action * 100} % of its width and height and title-safe at ${SAFE_FRAMES.title * 100} %, what a screen may crop of the edges; off by default. Kept for the visit. Without on, it toggles. Not an edit. Returns { on }.`,
    input: z.object({ on: z.boolean().optional().describe('Default: toggles') }),
    risk: 'read',
    run: ({ on }) => {
      const next = on ?? !useSequenceViewOptions.getState().safeFrames
      useSequenceViewOptions.setState({ safeFrames: next })
      return { on: next }
    },
  }),
  defineAction({
    name: 'levelSequence.showCurves',
    title: 'actions.levelSequence.showCurves',
    description:
      "The Curve Editor: shows, in the band's place, the curves of the track whose key is picked (levelSequence.selectKeys), each channel as the game plays it. A key dragged there moves in value and time (levelSequence.editKeys, levelSequence.moveKeys); the picked key's handles set its slopes. view lays the channels out, each scale fitted to what the band shows: absolute (the default) every channel on one shared scale, read against a value axis in the field's own words; stacked each channel keyed in a lane of its own, top to bottom, its curve filling it on its own scale and its name at the lane's start; normalized every channel over the whole height on its own scale, the curves over one another. Kept for the visit, per sequence. Without shown, it toggles, unless a view is given: then it stays as it is. Not an edit. Returns { shown, view }.",
    input: z.object({
      path: PATH,
      shown: z.boolean().optional(),
      view: z.enum(CURVE_VIEWS).optional().describe('Default: the view kept'),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, shown, view }) => {
      const at = await family.target(path)
      const held = sequenceEditorViewOf(at)
      const next = shown ?? (view === undefined ? !held.curves : held.curves)
      const curveView = view ?? held.curveView
      patchSequenceEditorView(at, { curves: next, curveView })
      return { shown: next, view: curveView }
    },
  }),
  defineAction({
    name: 'levelSequence.autoKey',
    title: 'actions.levelSequence.autoKey',
    description:
      "Auto Key: while on, an edit of a bound actor in the scene the sequence's tab shows — its working scene, open and edited; the gizmo, the Details panel, level.setTransform, engine.setActorFields — keys what it changed at the playhead instead of changing the scene, as long as this sequence is previewed in the viewport: its place, its visibility, and any engine setting levelSequence.fields lists (a light's intensity, a material's roughness, a field set by name), its track made where it has none; what no track keys (a name, a light's kind and what that kind brings) stays the scene's. An edit of a model's or an avatar's tab, or of the scene while the sequence's tab shows its own stage, stays that document's own. An edit of an actor the sequence carries (levelSequence.updateSpawn, its Details) is keyed alike, its template kept at rest. It also decides what a drag of the handles on an actor the sequence carries (levelSequence.selectSpawn) does: on, the channels moved are keyed at the playhead; off, they move its place at rest (levelSequence.updateSpawn's transform), save those its transform track keys, which only a key changes — the log says so, and a drag that moved only those changes nothing. One gizmo drag is one undo step of the sequence. Without on, it toggles. Not an edit.",
    input: z.object({ path: PATH, on: z.boolean().optional() }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, on }) => {
      const at = await family.target(path)
      const next = on ?? !sequenceEditorViewOf(at).autoKey
      patchSequenceEditorView(at, { autoKey: next })
      return { on: next }
    },
  }),
  defineAction({
    name: 'levelSequence.loopPreview',
    title: 'actions.levelSequence.loopPreview',
    description:
      "The Sequence editor's loop, on its transport: while on, the editor's preview (levelSequence.play) goes back to the start of the playback range at its end instead of stopping; off — the default —, it plays once. The preview alone: in the game, the sequencePlayer actor playing the sequence says whether it loops (level.updateActor { loop }). Kept for the visit. Without on, it toggles. Not an edit.",
    input: z.object({ path: PATH, on: z.boolean().optional().describe('Default: toggles') }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, on }) => {
      const at = await family.target(path)
      const next = on ?? !sequenceEditorViewOf(at).loop
      patchSequenceEditorView(at, { loop: next })
      return { on: next }
    },
  }),
]

/**
 * Every one of them the animation's — a sequence is the engine's `animation.sequence` —: refused
 * while the project switches it off, beside the modules a track or an actor of their input is of
 * (the Active track, the particles': both must be on).
 */
export const SEQUENCE_ACTIONS: ActionDef[] = ofModule('animation', [
  ...READ_ACTIONS,
  ...FILE_ACTIONS,
  ...EDIT_ACTIONS,
  ...AIM_ACTIONS,
  ...VIEW_ACTIONS,
])
