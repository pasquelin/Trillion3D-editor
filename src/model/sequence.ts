import { z } from 'zod'
import { CLIP_SPEED } from '@shared/domain/sceneModel'
import { SECOND, type Us } from '@shared/domain/time'
import { Actor, JsonValue, SceneTravel, type ActorKind } from './level'
import { SoundGroup } from './sound'

/**
 * A Level Sequence, a cinematic asset — a film of its own: actors bound to tracks of keys (of the
 * scene it plays in, or carried by it), the camera cuts that say which camera is on air, and the
 * events a game hears, along one clock.
 *
 * The file is this schema as JSON, `<name>.seq.json`, as a scene is its own in `.scene.json`:
 * what the editor holds is what it writes, and a file reads back through `sequenceFile.ts`. Times
 * are microseconds, ADS's unit (`shared/domain/time.ts`), so a change of frame rate never moves a
 * key. It holds the film alone: how it plays — when, looping, how fast, what it does to the game —
 * is the sequence player's, the actor of a scene that plays it (`level.ts`).
 */

export const SEQUENCE_EXTENSION = '.seq.json'
const FORMAT = 'trillion3d.levelSequence'
/**
 * 2: the loop, the play rate, « hold the last frame » and « play on start » left the file for the
 * sequence player that plays it. A file of version 1 is read without them (`sequenceFile.ts`), the
 * project's opening having put them on a sequence player of its scene first
 * (`project/sequenceMigration.ts`).
 */
export const SEQUENCE_VERSION = 2

/** ADS's `TIMELINE_TEMPLATES`: what a new sequence starts as, and what it was made for. */
export const SequenceTemplate = z.enum(['cinematic', 'dialogue', 'intro', 'gameplay', 'custom'])
export type SequenceTemplate = z.infer<typeof SequenceTemplate>
export const SEQUENCE_TEMPLATES = SequenceTemplate.options

/** How the curve leaves a key for the next one. */
export const Interpolation = z.enum(['cubic', 'linear', 'constant'])
export type Interpolation = z.infer<typeof Interpolation>
export const INTERPOLATIONS = Interpolation.options

/** Who sets a cubic key's slopes. */
export const TangentMode = z.enum(['auto', 'user', 'break', 'smartAuto'])
export type TangentMode = z.infer<typeof TangentMode>
export const TANGENT_MODES = TangentMode.options

/** Which side of a key a tangent or its handle is on. */
export type HandleSide = 'arrive' | 'leave'

/** Whether a tangent mode is one the engine works out itself: auto and smart auto. */
export const isAutoMode = (mode: TangentMode): boolean => mode === 'auto' || mode === 'smartAuto'

/** Which tangents of a cubic key carry a weight of their own, the length of their handle. */
export const WeightMode = z.enum(['none', 'arrive', 'leave', 'both'])
export type WeightMode = z.infer<typeof WeightMode>
export const WEIGHT_MODES = WeightMode.options

/** What a channel gives before its first key and after its last (the engine's extrapolations). */
export const Extrapolation = z.enum([
  'constant',
  'linear',
  'cycle',
  'cycleWithOffset',
  'oscillate',
  'none',
])
export type Extrapolation = z.infer<typeof Extrapolation>

/** What a track leaves once the sequence stops or ends: its last frame, or what it found. */
export const Completion = z.enum(['keep', 'restore'])
export type Completion = z.infer<typeof Completion>

export const SequenceKey = z.object({
  time: z.number().int().min(0).describe('Microseconds from the start of the sequence'),
  value: z.number(),
  interpolation: Interpolation.describe(
    'How the curve goes to the next key: cubic (smooth), linear (straight), constant (holds, then jumps)',
  ),
  tangentMode: TangentMode.describe(
    'Cubic keys: auto (smooths and never overshoots), smartAuto (from the neighbours’ own handles), user (one slope you set), break (two slopes)',
  ),
  /** Slopes in value units per second, as the curve arrives at and leaves the key. */
  arrive: z.number(),
  leave: z.number(),
  weightMode: WeightMode.optional().describe(
    'Which tangents carry a weight: none (a third of the segment), arrive, leave or both',
  ),
  arriveWeight: z.number().min(0).optional().describe('Length of the arriving handle'),
  leaveWeight: z.number().min(0).optional().describe('Length of the leaving handle'),
})
export type SequenceKey = z.infer<typeof SequenceKey>

/** One number over time — a channel of keys. Keys sorted, one per instant. */
export const SequenceChannel = z.object({
  keys: z.array(SequenceKey),
  preInfinity: Extrapolation.optional().describe('What it gives before its first key'),
  postInfinity: Extrapolation.optional().describe('What it gives after its last key'),
})
export type SequenceChannel = z.infer<typeof SequenceChannel>

/**
 * What a track drives on its actor. A transform is nine channels; a colour three, in
 * sRGB from 0 to 1; visibility one, 0 or 1, held from key to key.
 */
export const TrackProperty = z.enum([
  'transform',
  'visible',
  'lightIntensity',
  'lightColor',
  'materialColor',
  'fov',
  'active',
])
export type TrackProperty = z.infer<typeof TrackProperty>
export const TRACK_PROPERTIES = TrackProperty.options

type PropertyFacts = {
  /** The channels, by name, in their order. */
  channels: readonly string[]
  /** The actors it applies to; absent, every kind. */
  kinds?: readonly ActorKind[]
  /** What a new key of it takes when nothing is asked. */
  interpolation: Interpolation
  /** A bool: its keys hold until the next one, whatever is asked. */
  holds?: boolean
}

export const TRACK_FACTS: Record<TrackProperty, PropertyFacts> = {
  transform: {
    channels: [
      'locationX',
      'locationY',
      'locationZ',
      'rotationX',
      'rotationY',
      'rotationZ',
      'scaleX',
      'scaleY',
      'scaleZ',
    ],
    interpolation: 'cubic',
  },
  // A bool: it holds until the next key, whatever is asked.
  visible: { channels: ['visible'], interpolation: 'constant', holds: true },
  lightIntensity: { channels: ['intensity'], kinds: ['light'], interpolation: 'cubic' },
  lightColor: { channels: ['r', 'g', 'b'], kinds: ['light'], interpolation: 'cubic' },
  materialColor: { channels: ['r', 'g', 'b'], kinds: ['mesh'], interpolation: 'cubic' },
  fov: { channels: ['fov'], kinds: ['camera'], interpolation: 'cubic' },
  // A particle effect's track: the effect spawns while 1, stops spawning at 0.
  active: {
    channels: ['active'],
    kinds: ['particleEffect'],
    interpolation: 'constant',
    holds: true,
  },
}

/** Whether a track of this property means anything on an actor of that kind. */
export const appliesTo = (property: TrackProperty, kind: ActorKind): boolean =>
  TRACK_FACTS[property].kinds?.includes(kind) ?? true

export const SequenceTrack = z
  .object({
    id: z.string().min(1),
    property: TrackProperty,
    channels: z.array(SequenceChannel),
    completion: Completion.optional().describe(
      'At the end: keep the last frame or restore what it found; absent, the game keeps and the preview restores',
    ),
  })
  .refine(track => track.channels.length === TRACK_FACTS[track.property].channels.length, {
    message: 'a track holds one channel per value of its property (transform: 9, colours: 3)',
  })
export type SequenceTrack = z.infer<typeof SequenceTrack>

/** How fast a section may play: as fast as a model actor's clip. */
export const SECTION_RATE = CLIP_SPEED

/**
 * One clip on a model's Skeletal Animation track — a skeletal animation section,
 * ADS's `ClipRef`: from `start` for `duration`, `offset` into the clip at `playRate`, looping or
 * holding its last frame, easing in and out over its neighbours. Every time is microseconds,
 * `offset` included: the clip's own clock, before its rate.
 */
export const SequenceAnimSection = z.object({
  id: z.string().min(1),
  clip: z
    .string()
    .min(1)
    .describe(
      "A clip the model ships, by its name, or a motion file of the project ('Animations/Run.glb')",
    ),
  start: z.number().int().min(0),
  duration: z.number().int().positive(),
  offset: z.number().int().min(0),
  playRate: z.number().min(SECTION_RATE.min).max(SECTION_RATE.max),
  loop: z.boolean(),
  /** The ease in and out: the weight rises and falls over these, sections blending. */
  fadeIn: z.number().int().min(0),
  fadeOut: z.number().int().min(0),
  /** Microseconds of the clip cut at its end. */
  endOffset: z.number().int().min(0).optional(),
  /** Microseconds into the cut clip its first lap starts at. */
  firstLoopStartOffset: z.number().int().min(0).optional(),
  reverse: z.boolean().optional().describe('Plays the clip backwards'),
  /** Its weight over time (the engine's Weight channel), 1 where it has no key. */
  weight: SequenceChannel.optional(),
})
export type SequenceAnimSection = z.infer<typeof SequenceAnimSection>

/** ADS's `ClipLane`: sections in one lane take turns, lanes play at once and average. */
export const SequenceAnimLane = z.object({
  id: z.string().min(1),
  sections: z.array(SequenceAnimSection),
})
export type SequenceAnimLane = z.infer<typeof SequenceAnimLane>

/** The Skeletal Animation track: the clips a bound model plays, lane by lane. */
export const SequenceAnimTrack = z.object({
  id: z.string().min(1),
  lanes: z.array(SequenceAnimLane).min(1),
  completion: Completion.optional().describe(
    'At the end: restore gives the model its own animation back (the default), keep holds the last pose',
  ),
})
export type SequenceAnimTrack = z.infer<typeof SequenceAnimTrack>

/**
 * What only a scene holds, never an actor a sequence carries: where its player starts, its
 * volumes — a trigger's events, an audio volume's walls round its sounds —, a joint between its
 * bodies, a group of its actors, where a sequence's own hangs from nothing, and a sequence player,
 * which plays a sequence in the scene that holds it.
 */
const SCENE_ONLY: ReadonlySet<string> = new Set<ActorKind>([
  'playerStart',
  'trigger',
  'group',
  'constraint',
  'audioVolume',
  'sequencePlayer',
])

/**
 * Whether an actor of `kind` is a scene's alone (`SCENE_ONLY`): `levelSequence.spawn` and Convert
 * to Spawnable refuse it, and a sequence's own stage offers none to place.
 */
export const isSceneOnly = (kind: string): boolean => SCENE_ONLY.has(kind)

/**
 * An actor of the scene it plays in, by its id — a possessable —, or one it carries (`spawn`), and
 * the tracks that drive it.
 */
export const SequenceBinding = z.object({
  id: z.string().min(1),
  actorId: z.string().min(1),
  player: z
    .boolean()
    .optional()
    .describe(
      "The player's pawn: wherever the sequence plays, the binding drives the pawn the player plays (on foot the Player Start the game began at, its model taking the Skeletal Animation track; the vehicle or aircraft driven), whatever actorId names. actorId stays the stand-in the Sequencer previews on — its spawn, for a spawnable: the game never builds it. With no pawn its tracks play nothing, the rest plays",
    ),
  /** The actor's name when it was bound: what the row says when the scene open lacks it. */
  name: z.string(),
  tracks: z.array(SequenceTrack),
  /** A model's Skeletal Animation track; absent, the sequence leaves its animation alone. */
  animation: SequenceAnimTrack.optional(),
  /**
   * A spawnable: the actor the sequence brings itself, in no scene file — built when the
   * sequence plays, taken away when it stops. Its id is `actorId`. Absent, the binding possesses
   * an actor of the scene.
   */
  spawn: Actor.optional(),
})
export type SequenceBinding = z.infer<typeof SequenceBinding>

/** One camera on air from `start` for `duration` — ADS's `CameraShot`, a camera cut section. */
export const CameraCut = z.object({
  id: z.string().min(1),
  /** A camera actor of the scene, or one the sequence carries. */
  cameraId: z.string().min(1),
  start: z.number().int().min(0),
  duration: z.number().int().positive(),
})
export type CameraCut = z.infer<typeof CameraCut>

/**
 * What the game does as the head passes an event, no code needed, besides telling it: take the
 * player to another scene, as a trigger's door does, or play a sequence, as a Sequence Player's
 * end does. What it names may be left to choose: it then does nothing.
 */
export const EventThen = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('openScene'),
    travel: SceneTravel.optional().describe(
      'The scene, and the Player Start the player arrives at; absent, nothing opens',
    ),
  }),
  z.object({
    kind: z.literal('playSequence'),
    sequence: z
      .string()
      .optional()
      .describe(
        'The sequence played, as game.sequence finds it — its .seq.json project path, its file name (Intro), or the name of a sequence player of the scene it plays in —: the first sequence player of that scene playing it, with its own settings, else that sequence on its own; absent, nothing plays',
      ),
  }),
])
export type EventThen = z.infer<typeof EventThen>
/** What an event may do then, by kind: its « Then » offers these, and nothing. */
export const EVENT_THEN_KINDS = EventThen.options.map(option => option.shape.kind.value)

/**
 * ADS's `TimelineEvent`: a call into the game — put on the bus under its name when the head
 * passes it, for scripts to hear through `game.on(name)` —, and what the game does then
 * (`then`), no script needed.
 */
export const SequenceEvent = z
  .object({
    id: z.string().min(1),
    at: z.number().int().min(0),
    name: z.string().min(1),
    payload: z.record(z.string(), JsonValue).optional(),
    /** Microseconds: told at every frame from `at` to here (an event repeater); absent, once. */
    until: z.number().int().min(0).optional(),
    fireForwards: z.boolean().optional().describe('Told when playing forwards; default true'),
    fireBackwards: z.boolean().optional().describe('Told when playing backwards; default true'),
    then: EventThen.optional().describe(
      "What the game does as the head passes it, besides telling it: openScene takes the player to travel's scene, playSequence plays sequence. Done each time the head passes its time — a repeater's at its start only, each lap of a loop again, on a skip as its event is told —, never by the editor's preview. Absent, nothing",
    ),
  })
  // A span that ends before it starts is one the engine refuses, and the sequence with it.
  .refine(event => event.until === undefined || event.until >= event.at, {
    message: 'a repeater ends at or after its start',
  })
export type SequenceEvent = z.infer<typeof SequenceEvent>

/**
 * A sound on the sequence's clock — an audio section, ADS's `TimelineMedia`: the project's
 * sound file, from `start` for `duration`, read from `offset` into the file, at `volume`.
 */
export const SequenceAudio = z.object({
  id: z.string().min(1),
  /** A sound of the project: `Audio/Theme.mp3`. */
  path: z.string().min(1),
  start: z.number().int().min(0),
  duration: z.number().int().positive(),
  /** Where in the file it starts, in microseconds. */
  offset: z.number().int().min(0),
  /** Linear gain, 1 as the file is. */
  volume: z.number().min(0).max(4),
  /** Its sound class (Project Settings › Audio); absent, Master's alone. */
  group: SoundGroup.optional(),
  loop: z.boolean().optional().describe('The sound loops: it is never resynced'),
  /** Microseconds its volume rises over from its start, and falls over to its end. */
  easeIn: z.number().int().min(0).optional(),
  easeOut: z.number().int().min(0).optional(),
  /** Its volume over time, times the constant volume; absent, none. */
  volumeCurve: SequenceChannel.optional(),
  pitch: SequenceChannel.optional().describe('Its pitch over time, 1 the sound’s own'),
})
export type SequenceAudio = z.infer<typeof SequenceAudio>

/**
 * Another sequence played inside this one — the Subsequences and Shots tracks: from `start`
 * for `duration`, its own clock running from its playback start plus `offset`. Its tracks,
 * cuts, events and sounds play with this sequence's; this one's own win where both speak.
 */
export const SequenceSub = z.object({
  id: z.string().min(1),
  /** A Level Sequence of the project: `Sequences/Shot1.seq.json`. */
  path: z.string().min(1),
  start: z.number().int().min(0),
  duration: z.number().int().positive(),
  offset: z.number().int().min(0),
})
export type SequenceSub = z.infer<typeof SequenceSub>

/** What a new event is called until it is renamed: the message a script listens for. */
export const DEFAULT_EVENT_NAME = 'Event'

export const MIN_FPS = 1
export const MAX_FPS = 240

export const Sequence = z
  .object({
    format: z.literal(FORMAT),
    version: z.literal(SEQUENCE_VERSION),
    template: SequenceTemplate,
    /**
     * Its working scene (`Level.id`), the one the person linked it to, or none: the scene its tab
     * shows while it is open. The world its tab shows is the world it acts on: that scene's actors
     * while it is open, what it carries otherwise (`workingScene.ts`). A binding whose actor is not
     * in the scene it plays in plays nothing.
     */
    levelId: z.string().nullable(),
    /** Display rate: the frames the ruler counts and the head snaps to. */
    fps: z.number().min(MIN_FPS).max(MAX_FPS),
    /** The playback range, in microseconds. */
    start: z.number().int().min(0),
    end: z.number().int().positive(),
    bindings: z.array(SequenceBinding),
    cuts: z.array(CameraCut),
    events: z.array(SequenceEvent),
    // Absent, it plays none.
    audio: z.array(SequenceAudio).default([]),
    subs: z.array(SequenceSub).default([]),
  })
  .refine(sequence => sequence.end > sequence.start, {
    message: 'the playback range ends after it starts',
  })
export type Sequence = z.infer<typeof Sequence>

/** ADS's `DEFAULT_FPS` and `DEFAULT_DURATION`: five seconds. */
const DEFAULT_SEQUENCE_FPS = 25
const DEFAULT_SEQUENCE_DURATION: Us = 5 * SECOND

export const emptySequence = (template: SequenceTemplate, levelId: string | null): Sequence => ({
  format: FORMAT,
  version: SEQUENCE_VERSION,
  template,
  levelId,
  fps: DEFAULT_SEQUENCE_FPS,
  start: 0,
  end: DEFAULT_SEQUENCE_DURATION,
  bindings: [],
  cuts: [],
  events: [],
  audio: [],
  subs: [],
})

/** A new channel set for a property: one empty channel per value. */
export const emptyChannels = (property: TrackProperty): SequenceChannel[] =>
  TRACK_FACTS[property].channels.map(() => ({ keys: [] }))
