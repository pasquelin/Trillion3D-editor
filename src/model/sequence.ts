import { z } from 'zod'
import { CLIP_SPEED } from '@shared/domain/sceneModel'
import { SECOND, type Us } from '@shared/domain/time'
import { engineKey } from '@shared/legacyNames'
import { moduleOfKind, moduleOfLens } from './kindModules'
import { Actor, JsonValue, OpenScene, Vec3, type ActorKind } from './level'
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
 * What a track drives on its actor, beside an engine setting of it (a `field` track): its transform
 * (nine channels), its visibility (one, 0 or 1, held from key to key), a particle effect's spawning
 * (one, held), a spawnable's being in the world at all — the reference's Spawned track (one, held),
 * a camera rail's mount position (one, 0 to 1 along it), a camera crane's arm length, pitch and yaw
 * (one each, as the reference's crane keys its three).
 */
export const OwnProperty = z.enum([
  'transform',
  'visible',
  'active',
  'spawned',
  'mountPosition',
  'armLength',
  'armPitch',
  'armYaw',
])
export type OwnProperty = z.infer<typeof OwnProperty>
export const OWN_PROPERTIES = OwnProperty.options

/**
 * The own tracks that key a camera rig's setting of the same name, the editor's and no engine
 * object's (`rigSettingOf`): a rail's mount position, a crane's arm.
 */
export type RigSetting = Extract<OwnProperty, 'mountPosition' | 'armLength' | 'armPitch' | 'armYaw'>
/** Every rig setting, in the own tracks' order. */
export const RIG_SETTINGS: readonly RigSetting[] = [
  'mountPosition',
  'armLength',
  'armPitch',
  'armYaw',
]
const rigSettings: ReadonlySet<OwnProperty> = new Set(RIG_SETTINGS)
export const isRigSetting = (property: OwnProperty): property is RigSetting =>
  rigSettings.has(property)

/**
 * The engine object a field track keys on its actor: a mesh's node (`object`) or its material, a
 * light actor's light, a camera actor's camera — the one its cuts look through — and that camera's
 * own post-process (`post`), the fields of the engine's `cameraPostProcess` table, which the engine
 * takes whole (`cameraLook.ts`).
 */
export const FieldTarget = z.enum(['object', 'material', 'light', 'camera', 'post'])
export type FieldTarget = z.infer<typeof FieldTarget>

/** The actors whose engine object a target is. */
const TARGET_KINDS: Record<FieldTarget, ActorKind> = {
  object: 'mesh',
  material: 'mesh',
  light: 'light',
  camera: 'camera',
  post: 'camera',
}

/** The targets an actor of `kind` has. */
export const fieldTargetsOf = (kind: ActorKind): FieldTarget[] =>
  FieldTarget.options.filter(target => TARGET_KINDS[target] === kind)

/**
 * A field's value as its track keys it: a number; a whole number, written rounded; a bool, 0 or 1,
 * held from key to key; one option of a list (`enum`), by its rank in the track's `options`, held
 * from key to key; a colour picked, r g b in sRGB from 0 to 1; a scale per channel
 * (`linearColor`), r g b as the engine holds them.
 */
export const FieldType = z.enum(['number', 'integer', 'bool', 'enum', 'color', 'linearColor'])
export type FieldType = z.infer<typeof FieldType>

/** One engine setting of an actor, as a field track names it: its object, its name, its type. */
const TrackField = z.object({
  target: FieldTarget,
  // The engine's name: one it gave up is read under the one it took (`engineKey`).
  field: engineKey(
    z
      .string()
      .min(1)
      .describe("The engine field's name, as levelSequence.fields lists it ('intensity')"),
  ),
  type: FieldType,
  // Kept in the file: a key holds a rank, and the engine's own list may change order or grow.
  options: z
    .array(z.string().min(1))
    .min(1)
    .optional()
    .describe(
      "An enum track's options, as the engine's table listed them when the track was made: a key's value is the rank of the option it holds (0 the first)",
    ),
})
/** A field track's kind: the engine setting it keys. */
type FieldKind = { property: 'field' } & z.infer<typeof TrackField>

/** What a track drives, apart from its keys: one of its own properties, or an engine field. A
 *  track is one. */
export type TrackKind = { property: OwnProperty } | FieldKind

/** The field tracks the editor's own tools key: a light's strength and colour, a material's
 *  colour, a lens's angle. */
export const LIGHT_INTENSITY: FieldKind = {
  property: 'field',
  target: 'light',
  field: 'intensity',
  type: 'number',
}
export const LIGHT_COLOR: FieldKind = {
  property: 'field',
  target: 'light',
  field: 'color',
  type: 'color',
}
export const MATERIAL_COLOR: FieldKind = {
  property: 'field',
  target: 'material',
  field: 'color',
  type: 'color',
}
export const CAMERA_FOV: FieldKind = {
  property: 'field',
  target: 'camera',
  field: 'fov',
  type: 'number',
}

/**
 * The tracks the editor's own tools key: the actor's own properties and the engine fields it
 * models itself — what Auto Key keys until the engine's schema is read, every field « + Track »
 * offers (`keyableFields`) once it is.
 */
export const EDITOR_TRACKS: readonly TrackKind[] = [
  ...OWN_PROPERTIES.map(property => ({ property })),
  LIGHT_INTENSITY,
  LIGHT_COLOR,
  MATERIAL_COLOR,
  CAMERA_FOV,
]

/** How a track's keys read: its channels and the key a new one is. */
type TrackFacts = {
  /** The channels, by name, in their order. */
  channels: readonly string[]
  /** What a new key of it takes when nothing is asked. */
  interpolation: Interpolation
  /** A bool or an option: its keys hold until the next one, whatever is asked. */
  holds?: boolean
}

const OWN_FACTS: Record<
  OwnProperty,
  TrackFacts & {
    kinds?: readonly ActorKind[]
    spawnable?: boolean
    /**
     * The engine module it is of (`projectModules.ts`): no new one is made while the project
     * switches it off — « + Track », `levelSequence.addTrack`, `levelSequence.addKey` —; one a
     * sequence holds stays, kept.
     */
    module?: string
  }
> = {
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
  visible: { channels: ['visible'], interpolation: 'constant', holds: true },
  // A particle effect's track: the effect spawns while 1, stops spawning at 0.
  active: {
    channels: ['active'],
    kinds: ['particleEffect'],
    interpolation: 'constant',
    holds: true,
    module: moduleOfKind('particleEffect'),
  },
  // A spawnable's alone (`isSpawnable`): it stands in the world while 1, out of it at 0.
  spawned: { channels: ['spawned'], spawnable: true, interpolation: 'constant', holds: true },
  // A camera rig's own settings, the editor's and no engine object's: own tracks, as `active`.
  mountPosition: { channels: ['mountPosition'], kinds: ['cameraRail'], interpolation: 'cubic' },
  armLength: { channels: ['armLength'], kinds: ['cameraCrane'], interpolation: 'cubic' },
  armPitch: { channels: ['armPitch'], kinds: ['cameraCrane'], interpolation: 'cubic' },
  armYaw: { channels: ['armYaw'], kinds: ['cameraCrane'], interpolation: 'cubic' },
}

const RGB = ['r', 'g', 'b']

/** A field's channels: its one value, which bears the field's name where it is shown, or a
 *  colour's three. */
const FIELD_FACTS: Record<FieldType, TrackFacts> = {
  number: { channels: ['value'], interpolation: 'cubic' },
  integer: { channels: ['value'], interpolation: 'cubic' },
  bool: { channels: ['value'], interpolation: 'constant', holds: true },
  enum: { channels: ['value'], interpolation: 'constant', holds: true },
  color: { channels: RGB, interpolation: 'cubic' },
  linearColor: { channels: RGB, interpolation: 'cubic' },
}

export const trackFacts = (kind: TrackKind): TrackFacts =>
  kind.property === 'field' ? FIELD_FACTS[kind.type] : OWN_FACTS[kind.property]

/**
 * What names a track among its binding's: its property, or its field as `<target>.<field>`
 * (`light.intensity`) — one track each, and the key a frame's values are read under.
 */
export const trackKey = (kind: TrackKind): string =>
  kind.property === 'field' ? `${kind.target}.${kind.field}` : kind.property

/**
 * What an agent names a track by (`trackName`, `levelSequence.addKey`): a property of its own, or
 * an engine field of the actor.
 */
export const TrackName = z.union([
  OwnProperty,
  // The engine's name, read as a track's field is (`engineKey`).
  z
    .object({ target: FieldTarget, field: engineKey(z.string().min(1)) })
    .describe('An engine field of the actor, as levelSequence.fields lists it'),
])
export type TrackName = z.infer<typeof TrackName>

export const trackName = (kind: TrackKind): TrackName =>
  kind.property === 'field' ? { target: kind.target, field: kind.field } : kind.property

/**
 * The engine module a track is of, by the name an agent gives it (`trackName`, `animation` the
 * Skeletal Animation's): an own track's (an effect's spawning: the particles'); a camera's field
 * that sets its depth of field, the effects' (`moduleOfLens`: its aperture, its focus); any other
 * field's, none.
 */
export function moduleOfTrack(name: TrackName | 'animation' | undefined): string | undefined {
  if (typeof name === 'object')
    return name.target === 'camera' ? moduleOfLens(name.field) : undefined
  return name !== undefined && name !== 'animation' ? OWN_FACTS[name].module : undefined
}

/**
 * The engine module a track a sequence holds is of (`moduleOfTrack`, by its name): while the
 * project switches it off the track is no line of the Sequence editor and its keys are neither picked
 * nor changed — the sequence keeps them as they are, and they come back with the module.
 */
export const moduleOfHeldTrack = (track: TrackKind): string | undefined =>
  moduleOfTrack(trackName(track))

/**
 * Whether a track of this kind means anything on an actor of that kind, bound as a spawnable or
 * not (`isSpawnable`): a Spawned track keys a spawnable alone.
 */
export function appliesTo(kind: TrackKind, actor: ActorKind, spawnable = false): boolean {
  if (kind.property === 'field') return TARGET_KINDS[kind.target] === actor
  const facts = OWN_FACTS[kind.property]
  if (facts.spawnable && !spawnable) return false
  return facts.kinds?.includes(actor) ?? true
}

const TRACK_BASE = {
  id: z.string().min(1),
  channels: z.array(SequenceChannel),
  completion: Completion.optional().describe(
    'At the end: keep the last frame or restore what it found; absent, the game keeps and the preview restores',
  ),
}

export const SequenceTrack = z
  .discriminatedUnion('property', [
    z.object({ ...TRACK_BASE, property: OwnProperty }),
    z.object({ ...TRACK_BASE, property: z.literal('field'), ...TrackField.shape }),
  ])
  .refine(track => track.channels.length === trackFacts(track).channels.length, {
    message:
      'a track holds one channel per value of what it drives (transform: 9, colours: 3, a number, a bool or an option: 1)',
  })
  .refine(
    track =>
      track.property !== 'field' || (track.type === 'enum') === (track.options !== undefined),
    { message: 'an enum track lists its options, and no other track has any' },
  )
export type SequenceTrack = z.infer<typeof SequenceTrack>
export type FieldTrack = Extract<SequenceTrack, { property: 'field' }>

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
 * bodies, a group of its actors, and a sequence player, which plays a sequence in the scene that
 * holds it.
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

/** What names the binding a camera aims at: another of its sequence, the Player binding too. */
const AIM_TARGET = z
  .string()
  .min(1)
  .describe(
    "Another binding of the sequence, by id (levelSequence.get lists them) — the Player binding too, the player's avatar in the game, its stand-in in the Sequence editor. One whose actor plays nothing leaves the camera as keyed",
  )

/**
 * Where a camera binding keeps another binding in frame — the reference film camera's Look at
 * Tracking: the actor tracked, the point on it looked at, how fast the view turns to it.
 */
export const CameraLookAt = z.object({
  bindingId: AIM_TARGET,
  offset: Vec3.optional().describe(
    "Metres from the target's origin to the point looked at, in the target's own frame — turning with it, never scaled —, as the reference's Relative Offset: [0, 1.6, 0] looks at a standing figure's head. Absent, its origin",
  ),
  speed: z
    .number()
    .min(0)
    .optional()
    .describe(
      "How fast the view turns to the point, as the reference's interpolation speed: each frame it turns speed × the frame's seconds of the way there, all of it at most (2: half the way in a quarter second). Absent or 0, at once",
    ),
})
export type CameraLookAt = z.infer<typeof CameraLookAt>

/**
 * Where a camera binding stands by another binding, as the reference's attach puts an actor on its
 * parent — its place only: at the target's place plus `offset`, its keyed location read relative
 * to that place.
 */
export const CameraFollow = z.object({
  bindingId: AIM_TARGET,
  offset: Vec3.optional().describe(
    "Metres from the target's origin the camera stands at, in the world's axes: it goes where the target goes and never turns with it (a look at aims it). A location its transform track keys adds to it, read relative to the target as an attach reads its keys. Absent, the target's origin",
  ),
})
export type CameraFollow = z.infer<typeof CameraFollow>

/**
 * Where a camera binding keeps another binding in focus — the reference film camera's Tracking
 * focus method, its Actor to Track a binding: the point on it the plane in focus goes through.
 */
export const CameraFocusOn = z.object({
  bindingId: AIM_TARGET,
  offset: Vec3.optional().describe(
    "Metres from the target's origin to the point kept in focus, in the target's own frame — turning with it, never scaled —, as the reference's Relative Offset: [0, 1.6, 0] a standing figure's eyes. Absent, its origin",
  ),
})
export type CameraFocusOn = z.infer<typeof CameraFocusOn>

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
      "The player's avatar: wherever the sequence plays, the binding drives the avatar the player plays (on foot the Player Start the game began at, its model taking the Skeletal Animation track; the vehicle or aircraft driven), whatever actorId names. actorId stays the stand-in the Sequence editor previews on — its spawn, for a spawnable: the game never builds it. With no avatar its tracks play nothing, the rest plays",
    ),
  /** The actor's name when it was bound: what the row says when the scene open lacks it. */
  name: z.string(),
  tracks: z.array(SequenceTrack),
  /** A model's Skeletal Animation track; absent, the sequence leaves its animation alone. */
  animation: SequenceAnimTrack.optional(),
  /**
   * A spawnable: the actor the sequence brings itself, in no scene file — built when the
   * sequence plays, taken away when it stops; in the world meanwhile as its Spawned track says and,
   * in a sub-sequence, during its section alone. Its id is `actorId`. Its `parentId`, null or
   * another actor the sequence carries, which it hangs under (`hangingRefused`). Absent, the
   * binding possesses an actor of the scene.
   */
  spawn: Actor.optional().describe(
    "A spawnable's actor, as level.addActor makes one. Its parentId is null, or the id of another actor this sequence carries (a spawnable, not a Player binding): it hangs under that one — on its mount when it is a camera rail, a crane or an arm camera —, its transform and keys in that frame, out of the world while its parent is",
  ),
  lookAt: CameraLookAt.optional().describe(
    'A camera binding: it keeps another binding in frame, every frame after its tracks are written, its keyed rotation overridden (levelSequence.aim)',
  ),
  follow: CameraFollow.optional().describe(
    'A camera binding: it stands where another binding goes, plus an offset, its keyed location relative to it (levelSequence.aim)',
  ),
  focusOn: CameraFocusOn.optional().describe(
    'A camera binding: it keeps another binding in focus while it is the view, whatever its own focus method, with its own aperture, blades and smoothing (levelSequence.aim)',
  ),
})
export type SequenceBinding = z.infer<typeof SequenceBinding>

/**
 * Whether the sequence builds the binding's actor itself — a spawnable that no Player binding
 * hands the game's avatar —: what a Spawned track keys alone.
 */
export const isSpawnable = (binding: Pick<SequenceBinding, 'spawn' | 'player'>): boolean =>
  binding.spawn !== undefined && binding.player !== true

/**
 * Why `bindings` hang an actor the sequence carries where it cannot hang, or null. It hangs under
 * another actor the same sequence carries and builds — a spawnable, never an actor of a scene,
 * which the sequence does not own, nor a Player binding, which the game never builds —, never
 * under itself nor under one hung below it, and a Player binding hangs under none.
 */
function hangingRefused(bindings: readonly SequenceBinding[]): string | null {
  const carrying = new Map(
    bindings.flatMap(binding => (binding.spawn ? [[binding.spawn.id, binding]] : [])),
  )
  for (const binding of bindings) {
    const spawn = binding.spawn
    const parentId = spawn?.parentId
    if (!spawn || !parentId) continue
    const parent = carrying.get(parentId)
    if (!parent)
      return `${spawn.name} hangs under ${parentId}, which this sequence does not carry: an actor it carries hangs only under another it carries`
    if (!isSpawnable(binding) || !isSpawnable(parent))
      return `${spawn.name} hangs under ${parent.name}: a Player binding neither hangs under an actor nor holds one, the game building none of it`
    const above = new Set([spawn.id])
    for (let up: string | null = parentId; up; up = carrying.get(up)?.spawn?.parentId ?? null) {
      if (above.has(up))
        return `The actors ${spawn.name} hangs under come round in a loop: none hangs under itself, nor under one hung below it`
      above.add(up)
    }
  }
  return null
}

/**
 * Why the binding `bindingId` cannot be made the Player binding (`hangingRefused`): the actor it
 * carries hangs under another the sequence carries (`hangs`), or one hangs under it (`holds`);
 * null where it can.
 */
export function playerRefusal(
  sequence: Pick<Sequence, 'bindings'>,
  bindingId: string,
): 'hangs' | 'holds' | null {
  const spawn = sequence.bindings.find(binding => binding.id === bindingId)?.spawn
  if (!spawn) return null
  if (spawn.parentId) return 'hangs'
  return sequence.bindings.some(binding => binding.spawn?.parentId === spawn.id) ? 'holds' : null
}

/**
 * Why `family` — the actors asked, each with every actor hung below it — cannot go into the
 * sequence (`spawn`, Convert to Spawnable) or back into its scene: the first of them hung under an
 * actor that stays behind (`hangs`, under `parentId`), or, going in, the first that is a scene's
 * own (`sceneOnly`, `isSceneOnly`); null where it can.
 */
export function spawnableRefusal(
  family: readonly Actor[],
  spawn: boolean,
): { why: 'hangs'; actor: Actor; parentId: string } | { why: 'sceneOnly'; actor: Actor } | null {
  const ids = new Set(family.map(actor => actor.id))
  for (const actor of family) {
    const { parentId } = actor
    if (parentId && !ids.has(parentId)) return { why: 'hangs', actor, parentId }
    if (spawn && isSceneOnly(actor.kind)) return { why: 'sceneOnly', actor }
  }
  return null
}

/** `ids` and every actor the sequence carries hung below them, at any depth: a carried family. */
export function carriedFamily(
  sequence: Pick<Sequence, 'bindings'>,
  ids: readonly string[],
): string[] {
  const family = [...ids]
  for (let at = 0; at < family.length; at++)
    for (const { spawn } of sequence.bindings)
      if (spawn && spawn.parentId === family[at] && !family.includes(spawn.id))
        family.push(spawn.id)
  return family
}

/**
 * How a cut's eases go from one camera to the other, as the reference's view blends: cubic (slow
 * at both ends), linear, easeIn (slow away), easeOut (slow in), easeInOut.
 */
export const CutBlend = z.enum(['cubic', 'linear', 'easeIn', 'easeOut', 'easeInOut'])
export type CutBlend = z.infer<typeof CutBlend>
export const CUT_BLENDS = CutBlend.options
/** What a cut's eases go by when it names none, the reference's own. */
export const DEFAULT_CUT_BLEND: CutBlend = 'cubic'

/**
 * One camera on air from `start` for `duration` — ADS's `CameraShot`, a camera cut section —, and
 * its eases, a hard cut without: the view blends into it over its ease in, out of it over its ease
 * out (the reference's Ease In and Ease Out).
 */
export const CameraCut = z.object({
  id: z.string().min(1),
  /** A camera actor of the scene, or one the sequence carries. */
  cameraId: z.string().min(1),
  start: z.number().int().min(0),
  duration: z.number().int().positive(),
  easeIn: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe(
      'Microseconds from its start over which the view blends into it from the camera on air before: the shot ending as it starts, else the camera the game shows (the player’s, or the shot of a sequence playing under this one). Absent or 0, a hard cut',
    ),
  easeOut: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe(
      'Microseconds before its end over which the view blends back to the camera the game shows, where no shot starts as it ends (one that does takes over by its own ease in). Absent or 0, a hard cut',
    ),
  blend: CutBlend.optional().describe(
    'How its eases go from one camera to the other: cubic (the default), linear, easeIn, easeOut, easeInOut',
  ),
})
export type CameraCut = z.infer<typeof CameraCut>

/**
 * What the game does as the head passes an event, no code needed, besides telling it: take the
 * player to another scene, as a trigger's door does, or play a sequence, as a Sequence Player's
 * end does. What it names may be left to choose: it then does nothing.
 */
export const EventThen = z.discriminatedUnion('kind', [
  OpenScene,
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
 * cuts, events and sounds play with this sequence's; where both speak, the higher `bias` wins —
 * this one's own at a tie.
 */
export const SequenceSub = z.object({
  id: z.string().min(1),
  /** A Level Sequence of the project: `Sequences/Shot1.seq.json`. */
  path: z.string().min(1),
  start: z.number().int().min(0),
  duration: z.number().int().positive(),
  offset: z.number().int().min(0),
  bias: z
    .number()
    .int()
    .optional()
    .describe(
      "The reference's Hierarchical Bias: where it and the sequence holding it — or another section on air with it — key the same channel or both have a camera cut on air, the higher bias wins, the outer sequence's own tracks at 0 and a nested section's added to the one holding it. At a tie, the outer sequence's own win, then the section that starts later. Absent, 0",
    ),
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
  .superRefine((sequence, context) => {
    const refused = hangingRefused(sequence.bindings)
    if (refused) context.addIssue({ code: 'custom', path: ['bindings'], message: refused })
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

/** A new channel set for a track: one empty channel per value. */
export const emptyChannels = (kind: TrackKind): SequenceChannel[] =>
  trackFacts(kind).channels.map(() => ({ keys: [] }))
