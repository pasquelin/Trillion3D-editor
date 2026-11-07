import { z } from 'zod'
import { nameOf } from '@shared/domain/folder'
import { CLIP_SPEED } from '@shared/domain/sceneModel'
import { SECOND, type Us } from '@shared/domain/time'
import { Actor, JsonValue, type ActorKind } from './level'
import { SoundGroup } from './sound'

/**
 * A Level Sequence, a cinematic asset: actors of one scene bound to tracks of keys, the
 * camera cuts that say which camera is on air, and the events a game hears, along one clock.
 *
 * The file is OpenTimelineIO (`sequenceOtio.ts`), the format AI Desktop Studio writes its
 * timelines in; this is what the editor holds of it. Times are microseconds, ADS's unit
 * (`shared/domain/time.ts`), so a change of frame rate never moves a key.
 */

export const SEQUENCE_EXTENSION = '.otio'

/** `Intro` for `Sequences/Intro.otio`: what `game.sequence` is asked with, and what a nest shows. */
export const sequenceName = (path: string): string => nameOf(path).replace(/\.otio$/i, '')

/** ADS's `TIMELINE_TEMPLATES`: what a new sequence starts as, and what it was made for. */
export const SequenceTemplate = z.enum(['cinematic', 'dialogue', 'intro', 'gameplay', 'custom'])
export type SequenceTemplate = z.infer<typeof SequenceTemplate>
export const SEQUENCE_TEMPLATES = SequenceTemplate.options

/** How the curve leaves a key for the next one. */
export const Interpolation = z.enum(['cubic', 'linear', 'constant'])
export type Interpolation = z.infer<typeof Interpolation>
export const INTERPOLATIONS = Interpolation.options

/** Who sets a cubic key's slopes. */
export const TangentMode = z.enum(['auto', 'user', 'break'])
export type TangentMode = z.infer<typeof TangentMode>
export const TANGENT_MODES = TangentMode.options

export const SequenceKey = z.object({
  time: z.number().int().min(0).describe('Microseconds from the start of the sequence'),
  value: z.number(),
  interpolation: Interpolation.describe(
    'How the curve goes to the next key: cubic (smooth), linear (straight), constant (holds, then jumps)',
  ),
  tangentMode: TangentMode.describe(
    'Cubic keys: auto (the editor smooths and never overshoots), user (one slope you set), break (two slopes)',
  ),
  /** Slopes in value units per second, as the curve arrives at and leaves the key. */
  arrive: z.number(),
  leave: z.number(),
})
export type SequenceKey = z.infer<typeof SequenceKey>

/** One number over time — a channel of keys. Keys sorted, one per instant. */
const SequenceChannel = z.object({ keys: z.array(SequenceKey) })
type SequenceChannel = z.infer<typeof SequenceChannel>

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
})
export type SequenceAnimTrack = z.infer<typeof SequenceAnimTrack>

/** An actor of the scene, by its id — a possessable — and the tracks that drive it. */
export const SequenceBinding = z.object({
  id: z.string().min(1),
  actorId: z.string().min(1),
  /** The actor's name when it was bound: what the row says when the actor is not in the scene. */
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
  /** A camera actor of the scene. */
  cameraId: z.string().min(1),
  start: z.number().int().min(0),
  duration: z.number().int().positive(),
})
export type CameraCut = z.infer<typeof CameraCut>

/**
 * ADS's `TimelineEvent`: a call into the game, never a behaviour of its own — put on the bus
 * under its name when the head passes it, for scripts to hear through `game.on(name)`.
 */
export const SequenceEvent = z.object({
  id: z.string().min(1),
  at: z.number().int().min(0),
  name: z.string().min(1),
  payload: z.record(z.string(), JsonValue).optional(),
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
})
export type SequenceAudio = z.infer<typeof SequenceAudio>

/**
 * Another sequence played inside this one — the Subsequences and Shots tracks: from `start`
 * for `duration`, its own clock running from its playback start plus `offset`. Its tracks,
 * cuts, events and sounds play with this sequence's; this one's own win where both speak.
 */
export const SequenceSub = z.object({
  id: z.string().min(1),
  /** A Level Sequence of the project: `Sequences/Shot1.otio`. */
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
    template: SequenceTemplate,
    /** The scene (`Level.id`) whose actors it binds, and the one « play on start » plays in. */
    levelId: z.string().nullable(),
    /** Display rate: the frames the ruler counts and the head snaps to. */
    fps: z.number().min(MIN_FPS).max(MAX_FPS),
    /** The playback range, in microseconds. */
    start: z.number().int().min(0),
    end: z.number().int().positive(),
    loop: z.boolean(),
    /** Auto-play: played as the scene starts, in play mode and in the exported game. */
    playOnStart: z.boolean(),
    bindings: z.array(SequenceBinding),
    cuts: z.array(CameraCut),
    events: z.array(SequenceEvent),
    // Absent from a sequence written before sound: it plays none.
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
  template,
  levelId,
  fps: DEFAULT_SEQUENCE_FPS,
  start: 0,
  end: DEFAULT_SEQUENCE_DURATION,
  loop: false,
  playOnStart: false,
  bindings: [],
  cuts: [],
  events: [],
  audio: [],
  subs: [],
})

/** A new channel set for a property: one empty channel per value. */
export const emptyChannels = (property: TrackProperty): SequenceChannel[] =>
  TRACK_FACTS[property].channels.map(() => ({ keys: [] }))
