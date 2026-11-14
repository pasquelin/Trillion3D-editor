import { z } from 'zod'
import { orElse } from '@shared/promises'
import { frameDuration, secondsToUs, snapToFrame, usToSeconds, type Us } from '@shared/domain/time'
import { defineAction, editContext, type ActionDef } from '@/core/actions/registry'
import { currentViewport } from '@/engine/viewportRegistry'
import { createFields, fileFamily } from '@/features/document/fileDocumentFamily'
import { KEPT, LeavingAnswer } from '@/features/shell/Document/unsavedDocuments'
import { enterSequence, sequencerTrail, shownSequence } from '@/features/shell/documents'
import { showSequencer } from '@/features/shell/panels'
import { newId } from '@/helpers/ids'
import { JsonValue, type Actor, type Level } from '@/model/level'
import { MixGroup, SoundGroup } from '@/model/sound'
import {
  appliesTo,
  Completion,
  Extrapolation,
  Interpolation,
  MAX_FPS,
  MIN_FPS,
  SECTION_RATE,
  Sequence,
  SEQUENCE_EXTENSION,
  TangentMode,
  TRACK_FACTS,
  TRACK_PROPERTIES,
  TrackProperty,
  WeightMode,
  type SequenceAnimSection,
  type SequenceAudio,
  type SequenceChannel,
  type SequenceEvent,
} from '@/model/sequence'
import {
  addCut,
  addLane,
  bindActors,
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
  setKeys,
  setTrackSettings,
  trackById,
  unbind,
  type KeyAt,
} from '@/model/sequenceEdits'
import { soundDuration } from '@/runtime/audio/soundBuffers'
import { composedFrameAt } from '@/runtime/sequenceCompose'
import { cutAt, sectionsAt } from '@/runtime/sequenceEval'
import { newKey, settledChannel } from '@/runtime/sequenceCurve'
import { editorAssets } from '@/vfs/projectUrls'
import { currentValues } from '@/runtime/sequenceValues'
import { addActors, removeActors } from '@/model/edits'
import {
  editLevel,
  levelDocumentState,
  requireLevel,
  SCENE_DOCUMENT,
  useLevelStore,
} from '@/stores/level'
import { noProject, projectFs } from '@/stores/project'
import { patchSequencerView, sequencerViewOf } from '@/stores/sequencer'
import { LETTERBOX_ASPECTS, SAFE_FRAMES, useSequenceViewOptions } from '@/stores/sequenceView'
import { normalizePath } from '@/vfs/types'
import { clipRef, keyRef, keyRefParts, pickedIds } from '@/engines/timeline/sequenceBandRows'
import { sectionClipLength, storedSectionClip } from './animationClips'
import { createSequenceFile } from './createSequence'
import { jointMove, SCENE_HISTORY } from './jointHistory'
import { sequenceDocuments } from './sequenceDocuments'
import { SEQUENCE_PRESETS, SequencePreset } from './sequenceLibrary'
import { scrubTo, setPlaying } from './sequencePlayback'
import {
  leaving,
  refuseUnsaidTrail,
  sequencerCanOpen,
  settleSequencer,
  showSequence,
} from './sequencerTrail'
import { composedAt } from './subSequences'

/**
 * The Sequencer as agents drive it — Level Sequence editing, one action per gesture of
 * the Sequencer. Every edit is one undoable step of that sequence's own history; times are SECONDS
 * on the sequence's clock, snapped to its frames: whole frames by default.
 */

const PATH = z
  .string()
  .optional()
  .describe(
    `The Level Sequence, a ${SEQUENCE_EXTENSION} project path such as "Sequences/Intro.seq.json". Default: the one whose tab is open — one at a time, its tracks in the Sequencer below it (editor.state lists it among documents, kind levelSequence). One named on the Sequencer's trail is gone back up to; any other is shown there on a trail of its own, unless the trail holds unsaved work, settled only when it ends: then it is worked on unseen.`,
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

const FORMAT_HINT = `A Level Sequence is a ${SEQUENCE_EXTENSION} (JSON): { format: "trillion3d.levelSequence", version: 2, template (cinematic | dialogue | intro | gameplay | custom), levelId, fps, start, end, bindings, cuts, events, audio, subs }. It animates the actors of ONE scene (levelId): bindings (an actor by id; player: true makes it the player's pawn wherever it plays, levelSequence.playerBinding) hold tracks — ${TRACK_PROPERTIES.map(property => `${property} (${TRACK_FACTS[property].channels.join(', ')})`).join('; ')} — each track { id, property, channels, completion? }, a channel { keys, preInfinity?, postInfinity? }, a key { time (µs), value, interpolation: cubic | linear | constant, tangentMode: auto | smartAuto | user | break, arrive, leave (slopes per second), weightMode?: none | arrive | leave | both, arriveWeight?, leaveWeight? (the length of a tangent's handle, in seconds and values; only a cubic user or break key has them, the engine works an auto or smartAuto key's out and a linear key's are its chords) }. A channel goes on past its keys as preInfinity / postInfinity say: constant (the default, held), linear (the end key's slope), cycle, cycleWithOffset (each lap a lap's rise higher), oscillate (every other lap backwards) or none (no value, the actor keeps its own). completion says what a track leaves once the sequence stops or ends: keep (its last frame, the default of the game) or restore (what it found; the editor's preview always restores). Rotation is in degrees, colours 0-1 sRGB, visible 0 or 1. A model's binding may hold a Skeletal Animation track (animation: { id, lanes: [{ id, sections }], completion? }, restore by default: the model plays its own animation again): sections { clip, start, duration, offset (µs into the clip), playRate, loop, fadeIn, fadeOut (µs), endOffset? (µs cut off the clip's end), firstLoopStartOffset? (µs into the cut clip the first lap starts at), reverse?, weight? (a channel: the section's weight over the sequence's clock, 1 where it has no key) } play its clips over its own animation, lanes at once. Camera cuts { cameraId, start, duration } say which camera actor the game is seen through; events { at, name, payload, until?, fireForwards?, fireBackwards? } are put on the game's bus (scripts hear game.on(name)) — with until (µs, not before at) an event is told at every frame from at to until, a repeater; fireForwards / fireBackwards (true by default) say whether playing in that direction tells it. Sounds audio { path, start, duration, offset (µs into the file), volume, group?, loop?, easeIn?, easeOut? (µs the volume rises over from the start and falls over to the end), volumeCurve? (a channel, times volume; where it has no value the sound's own volume holds), pitch? (a channel, 1 the sound's own) } and sub-sequences subs { path, start, duration, offset } play on the same clock. Settings: fps, start / end (the playback range, µs). The file holds no playback: a sequencePlayer actor of a scene plays it (level.addActor { kind: "sequencePlayer", patch: { sequence: path, when, loop, playRate, pauseAtEnd, lockControls, hidePlayer, hideHud, skipKey, atEnd, bindings } }) — as the scene starts, as the player enters a trigger, on an event, or for a script. Scripts drive it with game.sequence(name).play() / pause() / stop() / seek(s) / onFinished(fn).`

const family = fileFamily({
  kind: 'levelSequence',
  documents: sequenceDocuments,
  schema: Sequence,
  extension: SEQUENCE_EXTENSION,
  noun: 'Level Sequence',
  // One tab at a time, its tracks in the Sequencer, on a trail of the sub-sequences gone into.
  shown: {
    current: shownSequence,
    show: showSequence,
    none: 'No Level Sequence is open in the Sequencer',
  },
})

const valueOf = (path: string): Sequence => family.value(path)

/** One undoable step of the sequence; the change refused before it is held when it is invalid. */
const edit = (path: string | undefined, change: (sequence: Sequence) => Sequence) =>
  family.edit(path, held => family.checked(change(held)))

/** Seconds as the sequence's clock holds them: microseconds, on a frame. */
const timeOf = (sequence: Sequence, seconds: number): Us =>
  snapToFrame(secondsToUs(seconds), sequence.fps)

/** The open scene, as long as it is the one the sequence animates. */
function sceneOf(sequence: Sequence): Level {
  const level = requireLevel()
  if (sequence.levelId && sequence.levelId !== level.id)
    throw new Error(
      `This sequence animates another scene (id ${sequence.levelId}), not the open one (${level.id}): open that scene first`,
    )
  return level
}

/** The sequence made the open scene's when it was nobody's yet: binding claims it. */
const claimed = (sequence: Sequence, level: Level): Sequence =>
  sequence.levelId ? sequence : { ...sequence, levelId: level.id }

/** The actors asked for: of the open scene, or spawned by the sequence when it carries them. */
function actorsOf(level: Level, ids: readonly string[] | undefined, sequence?: Sequence): Actor[] {
  const wanted = ids ?? useLevelStore.getState().selection
  if (wanted.length === 0)
    throw new Error('No actor given and none selected: pass actorIds (level.get lists them)')
  const spawned = sequence?.bindings.flatMap(binding => (binding.spawn ? [binding.spawn] : []))
  return wanted.map(id => {
    const named = (actor: Actor) => actor.id === id || actor.name === id
    const actor = level.actors.find(named) ?? spawned?.find(named)
    if (!actor) throw new Error(`No actor ${id} in the open scene`)
    return actor
  })
}

const ACTOR_IDS = z
  .array(z.string().min(1))
  .optional()
  .describe('Actor ids (or names) of the open scene. Default: the actors selected in the editor')

const KEY_REF = z.object({ trackId: z.string().min(1), time: SECONDS.describe('Seconds') })

const KEY_REFS = z
  .array(KEY_REF)
  .optional()
  .describe(
    'The keys, by track and time (levelSequence.get lists them). Default: the keys picked in the Sequencer',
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
    'The keys, by track, time and channel (levelSequence.get lists them). Default: the keys picked in the Sequencer',
  )

/** The keys asked for, or those picked in the Sequencer; refused when there are none. */
function keysOf(
  path: string,
  sequence: Sequence,
  keys: { trackId: string; time: number; channel?: number }[] | undefined,
): KeyAt[] {
  const refs: KeyAt[] = keys
    ? keys.map(key => ({ ...key, time: timeOf(sequence, key.time) }))
    : sequencerViewOf(path).selected.flatMap(id => keyRefParts(id) ?? [])
  if (refs.length === 0) throw new Error('No key given and none picked: pass keys')
  for (const ref of refs) {
    const channels = trackById(sequence, ref.trackId)?.track.channels.length
    if (channels === undefined) throw new Error(`No track ${ref.trackId} in this sequence`)
    if (ref.channel !== undefined && ref.channel >= channels)
      throw new Error(
        `Track ${ref.trackId} has ${channels} channels: channel is 0 to ${channels - 1}`,
      )
  }
  return refs
}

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
 * What `get` answers: the sequence, each binding named after its actor now, the head, and the trail
 * the Sequencer went down by to it when it shows it.
 */
function summary(path: string) {
  const sequence = valueOf(path)
  // The scene, behind a model or a pawn edited in front too: a sequence animates a scene.
  const level = levelDocumentState(SCENE_DOCUMENT)?.level
  const inScene = level?.id === sequence.levelId ? level : null
  const view = sequencerViewOf(path)
  const { trail } = sequencerTrail()
  return {
    ...family.held(path),
    sequence,
    scene: inScene ? { id: inScene.id, name: inScene.name } : null,
    bindings: sequence.bindings.map(binding => ({
      id: binding.id,
      actorId: binding.actorId,
      actor:
        binding.spawn?.name ??
        inScene?.actors.find(actor => actor.id === binding.actorId)?.name ??
        null,
      spawnable: binding.spawn !== undefined,
      player: binding.player === true,
      tracks: binding.tracks.map(track => ({
        id: track.id,
        property: track.property,
        keys: keyTimesOf([track]).map(usToSeconds),
      })),
      animation: binding.animation
        ? {
            trackId: binding.animation.id,
            lanes: binding.animation.lanes.map(lane => ({
              id: lane.id,
              sections: lane.sections.map(sectionInSeconds),
            })),
          }
        : null,
    })),
    playhead: usToSeconds(view.playhead),
    playing: view.playing,
    lockCameraCuts: useSequenceViewOptions.getState().lockCuts,
    trail: trail.at(-1) === path ? trail : [],
  }
}

const READ_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'levelSequence.list',
    title: 'actions.levelSequence.list',
    description: `Lists the Level Sequences (${SEQUENCE_EXTENSION}) of the project: path, the scene id they animate, range in seconds, counts of bindings, cuts and events, whether the editor holds unsaved changes of it. Also the templates levelSequence.create takes. What plays one in a scene is a sequencePlayer actor (level.find { kind: "sequencePlayer" }).`,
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
    description: `Reads a Level Sequence as the editor holds it (unsaved edits included) and shows it in the Sequencer: the whole sequence (times in µs), its bindings with the actor each names in the open scene (null when not there) and each track's key times in seconds, the playhead and whether it plays, and trail: the sequences the Sequencer went down through to it (levelSequence.enterSub), outermost first, it last — empty when the Sequencer does not show it. ${FORMAT_HINT}`,
    input: z.object({ path: PATH }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => summary(await family.target(path)),
  }),
  defineAction({
    name: 'levelSequence.evaluate',
    title: 'actions.levelSequence.evaluate',
    description:
      "What a Level Sequence says at a time, its sub-sequences playing with it: each bound actor's channel values (null where a channel has no key, the actor keeping its own), the Skeletal Animation sections under the head (null for an actor without that track), and the camera cut on air. Use it to check keys and interpolation without playing.",
    input: z.object({ path: PATH, time: SECONDS.describe('Seconds on the sequence clock') }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, time }) => {
      const at = await family.target(path, false)
      const frame = composedFrameAt(await composedAt(at, valueOf(at)), secondsToUs(time))
      return {
        bindings: frame.bindings.map(binding => ({
          actorId: binding.actorId,
          values: Object.fromEntries(
            Object.entries(binding.values).map(([property, values]) => [
              property,
              (values ?? []).map(value => value ?? null),
            ]),
          ),
          animation: binding.animation
            ? sectionsAt(binding.animation.lanes, binding.animation.time).map(sectionInSeconds)
            : null,
        })),
        cut: frame.cut,
      }
    },
  }),
]

/** What a sequence of version 1 held of how it plays: its sequence player's since (`level.ts`). */
const MOVED_PLAYBACK = ['loop', 'playRate', 'pauseAtEnd', 'playOnStart']

/** What `levelSequence.settings` answers an agent passing a setting the file no longer holds. */
const movedPlayback = (issue: z.core.$ZodRawIssue): string | undefined =>
  issue.code === 'unrecognized_keys' && issue.keys.some(key => MOVED_PLAYBACK.includes(key))
    ? `${issue.keys.join(', ')}: how a sequence plays is no longer the sequence's but the sequencePlayer actor's that plays it in a scene — loop, playRate, pauseAtEnd, and when for play on start (level.find { kind: "sequencePlayer" }, then level.updateActor; level.addActor { kind: "sequencePlayer", patch: { sequence: path } } places one)`
    : undefined

// Strict: it once took the playback, and an agent that still passes it must learn where it went.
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
    claimOpenScene: z
      .boolean()
      .optional()
      .describe('Makes it animate the open scene (its levelId)'),
  },
  { error: movedPlayback },
)

const FILE_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'levelSequence.create',
    title: 'actions.levelSequence.create',
    description: `Creates a Level Sequence for the open scene in <name>${SEQUENCE_EXTENSION} of the folder of the sequences role (Sequences by default, found by its role marker, laid down if missing) or of folder, opens it in its tab — its view of the open scene, its tracks in the Sequencer below — and returns its path and content. One sequence is open at a time: the new one takes the open one's tab and starts a trail of its own, ending the one shown, whose unsaved work — every sequence it went into — saveFirst saves or discardUnsaved drops first; said neither, the call is refused before anything is made, its folder included. With no scene open the file is made alone, as open: false makes it, a sequence's view being one of the open scene; shown says whether its tab shows it — not with no scene open, nor when new work landed on its trail meanwhile, which keeps that trail. Templates: AI Desktop Studio's five open blank on the scene's cameras: cinematic (8 s through the main camera: a cut and its transform and fov tracks), dialogue (10 s cutting between the first two cameras every 2.5 s), intro (the cinematic, played as the scene starts), gameplay (looping under the game's own camera, for a script), custom (empty, 5 s). Every preset is built from the open scene, a model or a pawn edited in front of it included (never from that model's or pawn's actors), and binds that scene (levelId; none with no scene open). A preset played on start or looping places its sequencePlayer actor in that scene, behind a model or a pawn in front too, playing it so, one undoable step of the scene's (player: its id in the answer); with no scene open, or another scene opened meanwhile (a copy of its file too), it places none, and playerNotPlaced says why and gives the level.addActor call that places one. All the others come keyed: the main camera (else one the sequence carries), the actor selected alone in the scene as subject, while the scene is the tab in front (else the scene's first prop, else a stand-in it carries), the selected or first light (else one it carries); moves are measured from each actor's current pose, and named beats are events a script hears with game.on. library.list { kind: "levelSequence" } says what each does, by family. ${FORMAT_HINT}`,
    input: LeavingAnswer.extend({
      template: SequencePreset.default('cinematic'),
      ...createFields('Intro', 'sequences'),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ template, name, folder, open, ...answer }, source) => {
      // With no scene open the file is made alone, as a Level Sequence asset is made at any time:
      // its tab, a view of the open scene, shows it once a scene is open.
      const shows = open && sequencerCanOpen()
      // Needing no wait, said before its folder is laid down.
      if (shows) refuseUnsaidTrail(source, answer)
      // Its folder and name claimed first, the Sequencer settled then, before the file is made: a
      // name taken drops nothing, and a refusal leaves no file nobody asked for.
      // The level's tab closed meanwhile, there is no Sequencer left to settle: made alone then.
      const { leave, drop } = leaving(() =>
        sequencerCanOpen() ? settleSequencer(source, answer) : Promise.resolve([]),
      )
      let made: Awaited<ReturnType<typeof createSequenceFile>>
      try {
        made = await createSequenceFile({
          template,
          name,
          folder,
          leave: shows ? leave : undefined,
        })
      } finally {
        // In the tick the Sequencer shows the new one: its view of the one left would read it back.
        drop()
      }
      if (!made) return KEPT
      if (shows) family.open(made.path)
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
    undo: `Undoes the last edit of a Level Sequence (⌘Z in its tab). The sequence whose tab is open with the scene shares ⌘Z with it: the most recent step of the two histories, the scene's and the sequence's, is undone, whichever tab is in front, and \`history\` says which ("${SCENE_HISTORY}" or the sequence's path), as level.undo does. Any other sequence undoes its own history alone.`,
    redo: `Redoes the last undone edit of a Level Sequence (⇧⌘Z in its tab). For the sequence whose tab is open with the scene, the step redone is the one undone last of the two histories, and \`history\` says which ("${SCENE_HISTORY}" or the sequence's path).`,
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
  const level = sceneOf(sequence)
  const [actor] = actorsOf(level, [actorId], sequence)
  if (actor?.kind !== 'model')
    throw new Error(`Animation sections play on model actors, not ${actor?.kind ?? 'this'}`)
  return { actor, ...ensureAnimTrack(claimed(sequence, level), actor, newId) }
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
          start: framedOr(sequence, time, sequencerViewOf(at).playhead),
          duration: timeOf(sequence, duration),
          offset: into,
          playRate: rate,
          loop: fields.loop ?? true,
          fadeIn: secondsToUs(fields.fadeIn ?? 0),
          fadeOut: secondsToUs(fields.fadeOut ?? 0),
          ...sectionExtras(fields),
        })
      })
      patchSequencerView(at, { selected: [clipRef('anim', id)] })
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

const EDIT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'levelSequence.settings',
    title: 'actions.levelSequence.settings',
    description:
      "Sets a Level Sequence's frame rate or playback range (seconds), or makes it animate the open scene. One undoable step; save with levelSequence.save. How it plays — loop, rate, hold the last frame, when it starts — is the sequencePlayer actor's that plays it in a scene (level.updateActor).",
    input: SETTINGS_INPUT,
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, fps, start, end, claimOpenScene }) => {
      const at = await edit(path, sequence => {
        const rate = fps ?? sequence.fps
        // The scene, behind a model or a pawn edited in front too: a sequence animates a scene.
        const level = claimOpenScene ? (levelDocumentState(SCENE_DOCUMENT)?.level ?? null) : null
        if (claimOpenScene && !level) throw new Error('No scene is open to animate')
        return {
          ...sequence,
          fps: rate,
          start: start === undefined ? sequence.start : snapToFrame(secondsToUs(start), rate),
          end: end === undefined ? sequence.end : snapToFrame(secondsToUs(end), rate),
          levelId: level ? level.id : sequence.levelId,
        }
      })
      return summary(at)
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
      const head = sequencerViewOf(at).playhead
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
      'Adds actors of the open scene to a Level Sequence (« Add actor to Sequencer »), each with a transform track, and makes the sequence animate that scene. One undoable step.',
    input: z.object({ path: PATH, actorIds: ACTOR_IDS }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, actorIds }) => {
      const at = await edit(path, sequence => {
        const level = sceneOf(sequence)
        return bindActors(claimed(sequence, level), actorsOf(level, actorIds), newId)
      })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.unbind',
    title: 'actions.levelSequence.unbind',
    description:
      'Takes bindings out of a Level Sequence with all their tracks and keys. One undoable step.',
    input: z.object({ path: PATH, bindingIds: z.array(z.string().min(1)).min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, bindingIds }) =>
      summary(await edit(path, sequence => unbind(sequence, bindingIds))),
  }),
  defineAction({
    name: 'levelSequence.addTrack',
    title: 'actions.levelSequence.addTrack',
    description: `Adds a track to an actor of the open scene, binding it first when it is not: ${TRACK_PROPERTIES.join(', ')} (lightIntensity and lightColor on lights, materialColor on meshes, fov on cameras, active on particle effects: 1 activates, 0 deactivates), or animation on a model actor (a Skeletal Animation track, one lane, sections added by levelSequence.addAnimation). An actor has one track per property. One undoable step.`,
    input: z.object({
      path: PATH,
      actorId: z.string().min(1),
      property: z.union([TrackProperty, z.literal('animation')]),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, actorId, property }) => {
      const at = await edit(path, sequence => {
        if (property === 'animation') return trackFor(sequence, actorId).sequence
        const level = sceneOf(sequence)
        const [actor] = actorsOf(level, [actorId], sequence)
        if (!actor || !appliesTo(property, actor.kind))
          throw new Error(`A ${property} track does not apply to ${actor?.kind ?? 'this'} actors`)
        return ensureTrack(claimed(sequence, level), actor, property, newId).sequence
      })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.removeTrack',
    title: 'actions.levelSequence.removeTrack',
    description:
      'Removes tracks (and their keys) from a Level Sequence — a Skeletal Animation track (its trackId) with its lanes and sections. One undoable step.',
    input: z.object({ path: PATH, trackIds: z.array(z.string().min(1)).min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, trackIds }) =>
      summary(await edit(path, sequence => removeTracks(sequence, trackIds))),
  }),
  defineAction({
    name: 'levelSequence.addKey',
    title: 'actions.levelSequence.addKey',
    description: `« Add key » (S): keys actors at a time from what they show now in the viewport (or the values given), binding them and adding the track first when needed. A key already at that time takes the new value. property: ${TRACK_PROPERTIES.join(', ')}; default transform; properties keys several at once (every track of a binding, say). values (with one property): one number per channel (transform: x, y, z location, rotation in degrees, scale; colours r, g, b from 0 to 1; visible 0 or 1); a null leaves that channel unkeyed. New keys are cubic with auto tangents (visibility holds), unless interpolation says otherwise. One undoable step.`,
    input: z.object({
      path: PATH,
      actorIds: ACTOR_IDS,
      property: TrackProperty.default('transform'),
      properties: z.array(TrackProperty).min(1).optional(),
      time: SECONDS.optional().describe('Seconds. Default: the playhead'),
      values: z.array(z.number().nullable()).optional(),
      interpolation: Interpolation.optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, actorIds, property, properties, time, values, interpolation }) => {
      const at = await family.target(path)
      const viewport = currentViewport()
      await edit(at, sequence => {
        const level = sceneOf(sequence)
        const when = framedOr(sequence, time, sequencerViewOf(at).playhead)
        let next = claimed(sequence, level)
        for (const actor of actorsOf(level, actorIds, sequence))
          for (const keyed of properties ?? [property]) {
            if (!appliesTo(keyed, actor.kind))
              throw new Error(`A ${keyed} key does not apply to ${actor.name} (${actor.kind})`)
            const made = ensureTrack(next, actor, keyed, newId)
            const given = properties ? undefined : values?.map(value => value ?? undefined)
            const now = given ?? currentValues(keyed, actor, viewport?.objectOf(actor.id) ?? null)
            next = setKeys(made.sequence, made.trackId, when, now, interpolation)
          }
        return next
      })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.removeKeys',
    title: 'actions.levelSequence.removeKeys',
    description: "Removes keys (every channel's key of the track at that time). One undoable step.",
    input: z.object({ path: PATH, keys: KEY_REFS }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, keys }) => {
      const at = await family.target(path)
      await edit(at, sequence => removeKeys(sequence, keysOf(at, sequence, keys)))
      patchSequencerView(at, { selected: [] })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.moveKeys',
    title: 'actions.levelSequence.moveKeys',
    description:
      "Moves keys by a number of seconds (negative earlier, never before 0); a key landing on another replaces it. A key given a channel moves alone, as the Curve Editor moves one curve's key; without one, every channel's key of the track at that time moves, as a diamond of the Sequencer's band. One undoable step; the moved keys stay picked.",
    input: z.object({ path: PATH, keys: CHANNEL_KEY_REFS, by: z.number().describe('Seconds') }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, keys, by }) => {
      const within = editContext()
      const at = await family.target(path)
      let moved: KeyAt[] = []
      const move = (sequence: Sequence) => {
        const refs = keysOf(at, sequence, keys)
        const delta = timeOf(sequence, Math.abs(by)) * Math.sign(by)
        moved = refs.map(ref => ({ ...ref, time: Math.max(0, ref.time + delta) }))
        return moveKeys(sequence, refs, delta)
      }
      await within(() => edit(at, move))
      patchSequencerView(at, { selected: moved.map(ref => keyRef(ref.trackId, ref.time)) })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.editKeys',
    title: 'actions.levelSequence.editKeys',
    description:
      "Sets keys' interpolation (cubic, linear, constant), tangent mode (auto, smartAuto, user, break), slopes (arrive, leave, value per second: setting one turns an auto key to user), weights (weightMode, arriveWeight, leaveWeight) or value, on every channel of the track or on one (channel: 0 for x / r). Visibility keys always hold. One undoable step.",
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
      const edited = (sequence: Sequence) => editKeys(sequence, keysOf(at, sequence, keys), change)
      await within(() => edit(at, edited))
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.trackSettings',
    title: 'actions.levelSequence.trackSettings',
    description:
      "Sets what a track does at the end — completion: keep holds its last frame, restore gives back what it found (absent: the game keeps, the editor's preview restores; a Skeletal Animation track restores by default) — and, on a property track, what its channels give before their first key and after their last (preInfinity, postInfinity: constant, linear, cycle, cycleWithOffset, oscillate, none). One undoable step.",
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
      summary(await edit(path, sequence => setTrackSettings(sequence, trackId, change))),
  }),
  defineAction({
    name: 'levelSequence.addCut',
    title: 'actions.levelSequence.addCut',
    description:
      'Puts a camera actor on air from a time (the Camera Cuts track): until the next cut, or the end of the range, unless duration says; the cut it falls in ends there. The game is seen through it while it lasts. One undoable step.',
    input: z.object({
      path: PATH,
      cameraId: z
        .string()
        .min(1)
        .optional()
        .describe('A camera actor id or name. Default: the selected camera'),
      start: SECONDS.optional().describe('Seconds. Default: the playhead'),
      duration: z.number().positive().optional().describe('Seconds'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, cameraId, start, duration }) => {
      const at = await family.target(path)
      const id = newId()
      await edit(at, sequence => {
        const level = sceneOf(sequence)
        // A spawned camera is cut to as a camera of the scene is, as cinematic cameras are.
        const pick = cameraId
          ? actorsOf(level, [cameraId], sequence)
          : actorsOf(level, undefined).filter(actor => actor.kind === 'camera')
        const camera = pick[0]
        if (camera?.kind !== 'camera')
          throw new Error('A camera cut needs a camera actor: pass cameraId, or select one')
        return addCut(claimed(sequence, level), {
          id,
          cameraId: camera.id,
          start: framedOr(sequence, start, sequencerViewOf(at).playhead),
          ...(duration ? { duration: timeOf(sequence, duration) } : {}),
        })
      })
      patchSequencerView(at, { selected: [clipRef('cut', id)] })
      return { ...summary(at), cutId: id }
    },
  }),
  defineAction({
    name: 'levelSequence.editCut',
    title: 'actions.levelSequence.editCut',
    description:
      'Moves, trims or changes the camera of a camera cut; it stays between its neighbours. Times in seconds. One undoable step.',
    input: z.object({
      path: PATH,
      cutId: z.string().min(1),
      cameraId: z.string().min(1).optional(),
      start: SECONDS.optional(),
      duration: z.number().positive().optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, cutId, cameraId, start, duration }) => {
      const at = await edit(path, sequence => {
        const camera = cameraId ? actorsOf(sceneOf(sequence), [cameraId], sequence)[0] : undefined
        if (camera && camera.kind !== 'camera') throw new Error(`${camera.name} is not a camera`)
        return editCut(sequence, cutId, {
          ...(camera ? { cameraId: camera.id } : {}),
          ...(start === undefined ? {} : { start: timeOf(sequence, start) }),
          ...(duration === undefined ? {} : { duration: timeOf(sequence, duration) }),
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
      'Adds an event key (the event track): when the playing head passes it, the game puts name on its bus with payload — a script hears it with game.on(name, data => …). One undoable step.',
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
        const when = framedOr(sequence, time, sequencerViewOf(at).playhead)
        return putEvent(sequence, {
          id,
          name,
          at: when,
          ...(payload ? { payload } : {}),
          ...eventExtras(sequence, fields, when),
        })
      })
      patchSequencerView(at, { selected: [clipRef('event', id)] })
      return { ...summary(at), eventId: id }
    },
  }),
  defineAction({
    name: 'levelSequence.editEvent',
    title: 'actions.levelSequence.editEvent',
    description:
      'Renames, moves (seconds), changes the payload of an event, makes it a repeater (until: told at every frame up to that second) or sets whether it fires playing forwards or backwards. One undoable step.',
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
          start: framedOr(sequence, time, sequencerViewOf(at).playhead),
          offset: into,
          // Without a duration, what its file lasts: that is off the frames, and kept.
          duration: Math.min(length - into, framedOr(sequence, duration, length)),
          volume: volume ?? 1,
          ...(group ? { group } : {}),
          ...audioExtras(fields),
        })
      })
      patchSequencerView(at, { selected: [clipRef('audio', id)] })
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
  ...ANIMATION_ACTIONS,
  defineAction({
    name: 'levelSequence.deletePicked',
    title: 'actions.levelSequence.deletePicked',
    description:
      'Delete: removes what is picked on the band — keys, camera cuts, events, sounds, sub-sequences, animation sections — as one undoable step.',
    input: z.object({ path: PATH }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path }) => {
      const at = await family.target(path)
      const picked = sequencerViewOf(at).selected
      if (picked.length === 0) throw new Error('Nothing is picked on the band')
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
      patchSequencerView(at, { selected: [] })
      return summary(at)
    },
  }),
  defineAction({
    name: 'levelSequence.addSub',
    title: 'actions.levelSequence.addSub',
    description:
      "Plays another Level Sequence of the project inside this one (the Subsequences and Shots tracks): from time for duration seconds (default its whole playback range), offset seconds into it. Its tracks, camera cuts, events and sounds play with this sequence's; this one's own win where both key the same channel or both have a cut on air. Refused when it animates another scene or would end up playing itself. One undoable step.",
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
        if (inner.levelId && sequence.levelId && inner.levelId !== sequence.levelId)
          throw new Error(`${subPath} animates another scene (id ${inner.levelId})`)
        const into = secondsToUs(offset ?? 0)
        const length = inner.end - inner.start
        if (into >= length)
          throw new Error(`${subPath} lasts ${usToSeconds(length)} s: offset is past its end`)
        return putSub(sequence, {
          id,
          path: subPath,
          start: framedOr(sequence, time, sequencerViewOf(at).playhead),
          offset: into,
          duration: framedOr(sequence, duration, length - into),
        })
      })
      patchSequencerView(at, { selected: [clipRef('sub', id)] })
      return { ...summary(at), subId: id }
    },
  }),
  defineAction({
    name: 'levelSequence.editSub',
    title: 'actions.levelSequence.editSub',
    description:
      'Moves (time) or trims (offset, duration, in seconds) a sub-sequence of the sequence. One undoable step.',
    input: z.object({
      path: PATH,
      subId: z.string().min(1),
      time: SECONDS.optional(),
      offset: SECONDS.optional(),
      duration: z.number().positive().optional(),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, subId, time, offset, duration }) => {
      const at = await edit(path, sequence => {
        const sub = sequence.subs.find(one => one.id === subId)
        if (!sub) throw new Error(`No sub-sequence ${subId} in this sequence`)
        return putSub(sequence, {
          ...sub,
          start: framedOr(sequence, time, sub.start),
          // Into the shot, as `addSub` takes it: an offset is not on this sequence's frames.
          offset: usOr(offset, sub.offset),
          duration: framedOr(sequence, duration, sub.duration),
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
      "Goes down into a sub-sequence of the sequence the Sequencer shows (one of its Subsequences or Shots, by its id: levelSequence.get lists sequence.subs), as « Go into the subsequence » in Details and a double-click on its section do: it takes that one's place in its tab and the Sequencer, whose breadcrumb grows by it (« Master › Shot »: trail in levelSequence.get, sequencer.trail in editor.state). Asks nothing: the one left stays held with its unsaved work. The way back up is files.open of a sequence on the trail, as a crumb does, asking nothing either. The trail's unsaved work — every sequence it went into — is settled together when it ends: the sequence's tab closed, a sequence opened that is not on it, the level's tab closed, another scene opened. Returns path and trail.",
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
      return { path: into, trail: sequencerTrail().trail }
    },
  }),
  defineAction({
    name: 'levelSequence.spawnable',
    title: 'actions.levelSequence.spawnable',
    description:
      '« Convert to Spawnable » (spawn: true): the bound actor leaves the scene and the sequence carries it, building it when it plays and taking it away when it stops — in the preview, play mode and the exported game. spawn: false (« Convert to Possessable ») puts it back in the open scene. Two undoable steps: one in the sequence, one in the scene. An actor with a parent or children stays possessed.',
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
      const level = sceneOf(sequence)
      const bindings = bindingIds.map(id => {
        const binding = sequence.bindings.find(one => one.id === id)
        if (!binding) throw new Error(`No binding ${id} in this sequence`)
        return binding
      })
      if (spawn) {
        const actors = bindings.flatMap(binding => {
          if (binding.spawn) return []
          const actor = level.actors.find(one => one.id === binding.actorId)
          if (!actor) throw new Error(`${binding.name} is not in the open scene`)
          if (actor.parentId || level.actors.some(one => one.parentId === actor.id))
            throw new Error(`${actor.name} has a parent or children: unparent it first`)
          return [actor]
        })
        await edit(at, held => spawnActors(held, actors))
        editLevel(`sequencer:spawn:${at}`, current =>
          removeActors(
            current,
            actors.map(actor => actor.id),
          ),
        )
      } else {
        const actors = bindings.flatMap(binding => (binding.spawn ? [binding.spawn] : []))
        editLevel(`sequencer:possess:${at}`, current => addActors(current, actors))
        await edit(at, held =>
          possessActors(
            held,
            actors.map(actor => actor.id),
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
      "Makes bindings the player's pawn (player: true) or gives them back to the actor they name (false). A Player binding drives, wherever the sequence plays, the pawn the player plays — on foot the Player Start the game began at, its model taking the Skeletal Animation track; the vehicle or aircraft driven — whatever its actor id; the Sequencer previews it on the actor it names. With no pawn its tracks play nothing. The scene is left as it is: a possessable keeps its actor there, and a spawnable stays one, its stand-in built by the Sequencer's preview alone — the game builds none, the pawn taking its place. One undoable step of the sequence.",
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

/** Why `path` is not in the Sequencer, and how it comes there. */
function unshownSaid(path: string): string {
  if (!sequencerCanOpen())
    return `${path} is not shown: no scene is open, and a sequence's tab is a view of the open scene. Open one first (level.open)`
  const shown = shownSequence()
  // As held, if read: the reason is said whatever the Sequencer has loaded.
  const subs = shown ? (sequenceDocuments.entryOf(shown)?.value.subs ?? []) : []
  const sub = subs.find(one => normalizePath(one.path) === path)
  const into = sub ? `, or go into it with levelSequence.enterSub { subId: "${sub.id}" }` : ''
  return `${path} is not shown in the Sequencer: its trail holds unsaved work; files.open it with saveFirst or discardUnsaved${into}`
}

const VIEW_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'levelSequence.play',
    title: 'actions.levelSequence.play',
    description:
      "Plays or pauses a Level Sequence in the editor (Space): its tab comes forward and the Sequencer comes up below it; the tab's view previews it — the scene's actors it animates move in the scene's own tab too, one scene —, looking through its camera cuts while they are locked (levelSequence.lockCameraCuts), once or round its playback range while the transport loops (levelSequence.loopPreview). It stops once its tab is hidden or the Sequencer put away. Without playing, it toggles. Not an edit.",
    input: z.object({ path: PATH, playing: z.boolean().optional() }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, playing }) => {
      const at = await family.target(path)
      const next = playing ?? !sequencerViewOf(at).playing
      // A sequence of another scene is not previewed here: refused, with the reason, rather than
      // reported as playing. One of no scene (sounds and events alone) plays on its own.
      if (next && valueOf(at).levelId) sceneOf(valueOf(at))
      // Played unseen it would sound with no Stop in reach — and, while a scene is open, stop the
      // one shown and start again on its own once shown.
      if (next && shownSequence() !== at) throw new Error(unshownSaid(at))
      if (next) showSequencer()
      setPlaying(at, next)
      return {
        playing: sequencerViewOf(at).playing,
        playhead: usToSeconds(sequencerViewOf(at).playhead),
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
      const head = sequencerViewOf(at).playhead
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
      'Picks keys in the Sequencer (what removeKeys, moveKeys and editKeys act on when given none). An empty list clears the pick. Not an edit.',
    input: z.object({
      path: PATH,
      keys: z.array(z.object({ trackId: z.string().min(1), time: SECONDS })),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, keys }) => {
      const at = await family.target(path)
      const sequence = valueOf(at)
      const selected = keys.map(key => keyRef(key.trackId, timeOf(sequence, key.time)))
      patchSequencerView(at, { selected })
      return { selected: selected.length }
    },
  }),
  defineAction({
    name: 'levelSequence.lockCameraCuts',
    title: 'actions.levelSequence.lockCameraCuts',
    description:
      "« Lock viewport to camera cuts », an option of the sequence's tab's view: while on, that view looks through the camera on air at the playhead (it cannot be navigated meanwhile); off — the default —, through its own eye. The scene's own tab keeps its own eye either way. Kept for the visit. Without locked, it toggles. Not an edit.",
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
      "The Curve Editor: shows, in the band's place, the curves of the track whose key is picked (levelSequence.selectKeys), each channel as the game plays it. A key dragged there moves in value and time (levelSequence.editKeys, levelSequence.moveKeys); the picked key's handles set its slopes. normalized: each channel on its own scale (a Normalized view) instead of one shared scale. Without shown, it toggles. Not an edit.",
    input: z.object({
      path: PATH,
      shown: z.boolean().optional(),
      normalized: z.boolean().optional(),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, shown, normalized }) => {
      const at = await family.target(path)
      const view = sequencerViewOf(at)
      const next = shown ?? (normalized === undefined ? !view.curves : view.curves)
      patchSequencerView(at, { curves: next, normalized: normalized ?? view.normalized })
      return { shown: next, normalized: normalized ?? view.normalized }
    },
  }),
  defineAction({
    name: 'levelSequence.autoKey',
    title: 'actions.levelSequence.autoKey',
    description:
      'Auto Key: while on, an edit of a bound actor in the scene — the gizmo, the Details panel, level.setTransform — keys the channels it changed at the playhead instead of changing the scene, as long as this sequence is previewed in the viewport. One gizmo drag is one undo step of the sequence. Without on, it toggles. Not an edit.',
    input: z.object({ path: PATH, on: z.boolean().optional() }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, on }) => {
      const at = await family.target(path)
      const next = on ?? !sequencerViewOf(at).autoKey
      patchSequencerView(at, { autoKey: next })
      return { on: next }
    },
  }),
  defineAction({
    name: 'levelSequence.loopPreview',
    title: 'actions.levelSequence.loopPreview',
    description:
      "The Sequencer's loop, on its transport: while on, the editor's preview (levelSequence.play) goes back to the start of the playback range at its end instead of stopping; off — the default —, it plays once. The preview alone: in the game, the sequencePlayer actor playing the sequence says whether it loops (level.updateActor { loop }). Kept for the visit. Without on, it toggles. Not an edit.",
    input: z.object({ path: PATH, on: z.boolean().optional().describe('Default: toggles') }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, on }) => {
      const at = await family.target(path)
      const next = on ?? !sequencerViewOf(at).loop
      patchSequencerView(at, { loop: next })
      return { on: next }
    },
  }),
]

export const SEQUENCE_ACTIONS: ActionDef[] = [
  ...READ_ACTIONS,
  ...FILE_ACTIONS,
  ...EDIT_ACTIONS,
  ...VIEW_ACTIONS,
]
