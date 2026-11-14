import { channelsOfPacked, packedColour } from '@shared/domain/color'
import { secondsToUs, snapToFrame, usToSeconds, type Us } from '@shared/domain/time'
import { clamp } from '@shared/numeric'
import { newId } from '@/helpers/ids'
import type { SequencePlayerSettings } from '@/model/sequencePlayer'
import { at as standing, lightActor, meshActor } from '@/model/factory'
import { actorsById } from '@/model/hierarchy'
import type { Actor, ActorOf, JsonValue, LightType, Shape, Vec3 } from '@/model/level'
import { worldTransformOf } from '@/model/playerGround'
import {
  emptySequence,
  type Interpolation,
  type Sequence,
  type SequenceTemplate,
  type TrackProperty,
} from '@/model/sequence'
import {
  addCut,
  bindActors,
  ensureTrack,
  putEvent,
  setKeys,
  spawnActors,
} from '@/model/sequenceEdits'
import { ZERO, type Quat } from '@/runtime/animation/quat'
import { aimed, camera as cameraActor, round } from '@/templates/build'
import {
  eulerNear,
  flatDirection,
  forwardOf,
  lookOf,
  plus,
  pointInParent,
  quatOfLook,
  rightOf,
  turnInParent,
  type Look,
  type Pose,
} from './pose'
import {
  camerasOf,
  castLight,
  castMesh,
  castPartners,
  castSubject,
  halfSizeOf,
  type PresetScene,
} from './stage'

/**
 * A preset being written: who it casts, and the keys, cuts and events it lays, through the edits
 * of `sequenceEdits.ts`. Seconds here, on the sequence's frames, as a person places a key. What the
 * scene does not offer the sequence brings itself: a spawnable stands only while it plays.
 */

export type Setup = {
  /** What the file says it was made for (ADS's five). */
  template: SequenceTemplate
  seconds: number
  /** How the sequence player placed with it plays it: looping, as the scene starts (`Preset`). */
  loop?: boolean
  playOnStart?: boolean
  fps?: number
}

/**
 * What a preset makes: its sequence, and the settings of the Sequence Player it is played by,
 * placed with it in the scene it is made for, where it asks for one.
 */
export type Preset = { sequence: Sequence; player?: SequencePlayerSettings }

/**
 * `sequence` with the player `setup` asks for: one that plays on start (the player's default),
 * else waits for a script, and loops or not; none for a preset that does neither.
 */
export function presetOf(
  sequence: Sequence,
  { loop, playOnStart }: Pick<Setup, 'loop' | 'playOnStart'>,
): Preset {
  if (!loop && !playOnStart) return { sequence }
  return {
    sequence,
    player: { ...(!playOnStart && { when: 'script' }), ...(loop && { loop: true }) },
  }
}

export type Recipe = (scene: PresetScene) => Preset

/** What a stand-in looks like when the scene offers nothing to move: a door for a door's cue. */
export type StandIn = {
  name: string
  shape: Shape
  size?: Record<string, number>
  /** Degrees, XYZ: a blade stands on its edge. */
  rotation?: Vec3
}

const PERSON: StandIn = { name: 'Stand-in', shape: 'capsule' }
const PROP: StandIn = { name: 'Stand-in', shape: 'box' }

/** Metres from what a camera films when nothing says; where a stand-in stands from a camera. */
export const FRAMING = 6

/** Metres between two who talk. */
const PARTNER_GAP = 1.8

type Channel = 'px' | 'py' | 'pz' | 'rx' | 'ry' | 'rz' | 'sx' | 'sy' | 'sz'
/** In the order of a transform track's channels (`TRACK_FACTS`). */
const CHANNELS: readonly Channel[] = ['px', 'py', 'pz', 'rx', 'ry', 'rz', 'sx', 'sy', 'sz']
/** A transform's channels by name: those not named keep the actor's own value. */
export type Channels = Partial<Record<Channel, number>>

export function ownChannels({ transform }: Actor): Record<Channel, number> {
  const [px, py, pz] = transform.position
  const [rx, ry, rz] = transform.rotation
  const [sx, sy, sz] = transform.scale
  return { px, py, pz, rx, ry, rz, sx, sy, sz }
}

export type Draft = {
  /** Seconds of the range. */
  readonly end: number
  /** The scene's cameras, the main one first, then those the sequence brings. */
  camera(index?: number): ActorOf<'camera'>
  subject(standIn?: StandIn): Actor
  mesh(standIn?: StandIn): ActorOf<'mesh'>
  /** Actors to share a shot with the subject: the scene's, then stand-ins beside it. */
  partners(count: number): Actor[]
  light(types?: readonly LightType[]): ActorOf<'light'>
  /** Where the subject is focused when one is cast or was brought; null while there is none. */
  subjectFocus(): Vec3 | null
  /** The props of the scene other than the subject, in order, none of them brought. */
  sceneProps(): Actor[]
  poseOf(actor: Actor): Pose
  /** Where a shot of this actor aims. */
  focusOf(actor: Actor): Vec3
  /** The metres a frame must hold of it, from its centre. */
  radiusOf(actor: Actor): number
  key(
    actor: Actor,
    property: TrackProperty,
    at: number,
    values: readonly number[],
    interpolation?: Interpolation,
  ): void
  /** A colour track keyed with a `#rrggbb`. */
  colour(
    actor: Actor,
    property: 'lightColor' | 'materialColor',
    at: number,
    colour: string,
    interpolation?: Interpolation,
  ): void
  transform(actor: Actor, at: number, channels: Channels, interpolation?: Interpolation): void
  /** A world position, in the actor's parent's space. */
  place(actor: Actor, at: number, position: Vec3, interpolation?: Interpolation): void
  /** A world look, as the angles nearest its last key. */
  aim(actor: Actor, at: number, look: Look, interpolation?: Interpolation): void
  pose(actor: Actor, at: number, pose: Pose, interpolation?: Interpolation): void
  /** A position and a turn in the actor's parent's space: what a hinge works in. */
  turn(
    actor: Actor,
    at: number,
    position: Vec3 | null,
    turn: Quat,
    interpolation?: Interpolation,
  ): void
  /** `steps` even strides over the span, each told its share of the way and its frame. */
  sweep(
    from: number,
    until: number,
    steps: number,
    visit: (share: number, at: number) => void,
  ): void
  cut(camera: ActorOf<'camera'>, at: number): void
  event(at: number, name: string, payload?: Record<string, JsonValue>): void
  /** The sequence, and the player its setup asks for. */
  made(): Preset
}

export function createDraft(scene: PresetScene, setup: Setup): Draft {
  const { level } = scene
  const blank = emptySequence(setup.template, level?.id ?? null)
  const fps = setup.fps ?? blank.fps
  let sequence: Sequence = { ...blank, fps, end: snapToFrame(secondsToUs(setup.seconds), fps) }
  const frameOf = (at: number): Us => clamp(snapToFrame(secondsToUs(at), fps), 0, sequence.end)

  const brought = (actor: Actor) => {
    sequence = spawnActors(bindActors(sequence, [actor], newId), [actor])
  }

  /** The cameras brought, by the index they answer to. */
  const cameras = new Map<number, ActorOf<'camera'>>()
  let standInActor: ActorOf<'mesh'> | null = null
  const partnersBrought: Actor[] = []
  /** The last angles keyed of each actor: what its next key stays nearest. */
  const lastAngles = new Map<string, Vec3>()

  const poseOf = (actor: Actor): Pose => {
    const { position, rotation } = level ? worldTransformOf(level, actor) : actor.transform
    return { position, look: lookOf(rotation) }
  }

  const focusOf = (actor: Actor): Vec3 => {
    const [x, y, z] = poseOf(actor).position
    // A model and a player stand on their feet; a mesh's origin is its middle.
    const lift = actor.kind === 'model' || actor.kind === 'playerStart' ? halfSizeOf(actor)[1] : 0
    return [x, y + lift, z]
  }

  const radiusOf = (actor: Actor): number => Math.max(...halfSizeOf(actor))

  /** A mesh standing on the floor, in the view of the scene's camera, else at the world's centre. */
  const standInFor = (look: StandIn): ActorOf<'mesh'> => {
    const made = meshActor(look.shape, look.name)
    const size = { ...made.size, ...look.size }
    const shaped = { ...made, size }
    const rest = { rotation: look.rotation ?? made.transform.rotation }
    const height = halfSizeOf(shaped)[1]
    const eye = camerasOf(level)[0]
    if (!eye) return { ...shaped, transform: standing([0, height, 0], rest) }
    const { position, look: view } = poseOf(eye)
    const ahead = flatDirection(ZERO, forwardOf(view), [0, 0, -1])
    const [x, , z] = plus(position, ahead, FRAMING)
    return { ...shaped, transform: standing([x, height, z], rest) }
  }

  const standIn = (look: StandIn): ActorOf<'mesh'> => {
    if (standInActor) return standInActor
    standInActor = standInFor(look)
    brought(standInActor)
    return standInActor
  }

  const subject = (look: StandIn = PERSON): Actor => castSubject(scene) ?? standIn(look)

  const subjectFocus = (): Vec3 | null => {
    const cast = castSubject(scene) ?? standInActor
    return cast ? focusOf(cast) : null
  }

  /** Framed on what it films, from the side a person looks at the scene from, a little above. */
  const camera = (index = 0): ActorOf<'camera'> => {
    const present = camerasOf(level)[index] ?? cameras.get(index)
    if (present) return present
    const filmed = subject()
    const focus = focusOf(filmed)
    const back = Math.max(FRAMING, radiusOf(filmed) * 4)
    const bearing = (index * Math.PI) / 4
    const position: Vec3 = plus(focus, [
      Math.sin(bearing) * back,
      back * 0.3,
      Math.cos(bearing) * back,
    ])
    const made = cameraActor(
      index === 0 ? 'Camera' : `Camera ${index + 1}`,
      { position, rotation: aimed(position, focus) },
      false,
    )
    cameras.set(index, made)
    brought(made)
    return made
  }

  const partners = (count: number): Actor[] => {
    const lead = subject()
    const cast = castPartners(scene, lead).slice(0, count)
    const beside = flatDirection(ZERO, rightOf(poseOf(camera()).look), [1, 0, 0])
    while (partnersBrought.length < count - cast.length) {
      const made = meshActor(PERSON.shape, `Partner ${partnersBrought.length + 1}`)
      const step = PARTNER_GAP * (partnersBrought.length + 1)
      const [x, , z] = plus(focusOf(lead), beside, step)
      const placed = { ...made, transform: standing([x, made.transform.position[1], z]) }
      partnersBrought.push(placed)
      brought(placed)
    }
    return [...cast, ...partnersBrought]
  }

  const light = (types?: readonly LightType[]): ActorOf<'light'> => {
    const cast = castLight(scene, types)
    if (cast) return cast
    const held = sequence.bindings.flatMap(binding =>
      binding.spawn?.kind === 'light' ? [binding.spawn] : [],
    )
    const present = held.find(one => !types || types.includes(one.light))
    if (present) return present
    const type = types?.[0] ?? 'point'
    const made = lightActor(type, type === 'directional' ? 'Sun' : 'Light')
    const target = subjectFocus()
    const aimedAtTarget = (): ActorOf<'light'> => {
      if (!target || type === 'directional') return made
      const position = plus(target, [1.5, 3, 1.5])
      return { ...made, transform: standing(position, { rotation: aimed(position, target) }) }
    }
    const placed = aimedAtTarget()
    brought(placed)
    return placed
  }

  const key: Draft['key'] = (actor, property, at, values, interpolation) => {
    const made = ensureTrack(sequence, actor, property, newId)
    sequence = setKeys(made.sequence, made.trackId, frameOf(at), values.map(round), interpolation)
  }

  const colour: Draft['colour'] = (actor, property, at, hex, interpolation) => {
    key(actor, property, at, channelsOfPacked(packedColour(hex) ?? 0), interpolation)
  }

  const transform: Draft['transform'] = (actor, at, channels, interpolation) => {
    const made = ensureTrack(sequence, actor, 'transform', newId)
    const values = CHANNELS.map(name => {
      const value = channels[name]
      return value === undefined ? undefined : round(value)
    })
    sequence = setKeys(made.sequence, made.trackId, frameOf(at), values, interpolation)
  }

  const parentOf = (actor: Actor) => {
    const parent = actor.parentId && level ? actorsById(level).get(actor.parentId) : undefined
    return parent && level ? worldTransformOf(level, parent) : null
  }

  const turn: Draft['turn'] = (actor, at, position, held, interpolation) => {
    const [rx, ry, rz] = eulerNear(held, lastAngles.get(actor.id) ?? actor.transform.rotation)
    lastAngles.set(actor.id, [rx, ry, rz])
    const [px, py, pz] = position ?? []
    transform(actor, at, { px, py, pz, rx, ry, rz }, interpolation)
  }

  const inParent = (actor: Actor, position: Vec3): Vec3 => {
    const parent = parentOf(actor)
    return parent ? pointInParent(parent, position) : position
  }

  const turnOf = (actor: Actor, look: Look): Quat => {
    const parent = parentOf(actor)
    return parent ? turnInParent(parent, quatOfLook(look)) : quatOfLook(look)
  }

  return {
    get end() {
      return usToSeconds(sequence.end)
    },
    camera,
    subject,
    mesh: (look = PROP) => castMesh(scene) ?? standIn(look),
    partners,
    light,
    subjectFocus,
    sceneProps: () => {
      const cast = castSubject(scene)
      return cast ? castPartners(scene, cast) : []
    },
    poseOf,
    focusOf,
    radiusOf,
    key,
    colour,
    transform,
    place: (actor, at, position, interpolation) => {
      const [px, py, pz] = inParent(actor, position)
      transform(actor, at, { px, py, pz }, interpolation)
    },
    aim: (actor, at, look, interpolation) => {
      turn(actor, at, null, turnOf(actor, look), interpolation)
    },
    pose: (actor, at, { position, look }, interpolation) => {
      turn(actor, at, inParent(actor, position), turnOf(actor, look), interpolation)
    },
    turn,
    sweep: (from, until, steps, visit) => {
      const [first, last] = [frameOf(from), frameOf(until)]
      const span = Math.max(1, last - first)
      const seen = new Set<Us>()
      for (let step = 0; step <= steps; step++) {
        const frame = frameOf(from + ((until - from) * step) / steps)
        if (seen.has(frame)) continue
        seen.add(frame)
        // The share at the frame the key lands on, so a pose never lags its own time.
        visit((frame - first) / span, usToSeconds(frame))
      }
    },
    cut: (eye, at) => {
      sequence = addCut(sequence, { id: newId(), cameraId: eye.id, start: frameOf(at) })
    },
    event: (at, name, payload) => {
      sequence = putEvent(sequence, {
        id: newId(),
        at: frameOf(at),
        name,
        ...(payload ? { payload } : {}),
      })
    },
    made: () => presetOf(sequence, setup),
  }
}
