import type { SequenceHandle } from '@game'
import type { Camera, Light, Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Actor } from '@/model/level'
import type { Sequence, TrackProperty } from '@/model/sequence'
import { packedColour } from '@shared/domain/color'
import { secondsToUs, usToSeconds, type Us } from '@shared/domain/time'
import { DEG } from '@shared/vec3'
import { isMesh } from './actors'
import { applyTransform } from './build'
import { cameraFor, lensOf } from './lens'
import { effectAt } from './particles/effects'
import { guarded, type ScriptLog } from './scripting'
import type { SequenceSounds } from './sequenceAudio'
import type { SequencedAnimation } from './sequenceAnimation'
import { createSequenceClock } from './sequenceClock'
import { composedFrameAt, composeSequence, type SequenceLookup } from './sequenceCompose'
import {
  channelsOfPacked,
  eventsBetween,
  headAfter,
  packedOfChannels,
  withinRange,
  type ChannelValues,
  type SequenceFrame,
} from './sequenceEval'

/**
 * A sequence played on engine objects — a Level Sequence player. The editor's preview
 * writes a frame with `applyFrame`, play mode and the exported game run a `SequencePlayer`.
 * Nothing here knows React or the editor: it ships in the exported player.
 */

/**
 * An actor of the scene and the engine object that stands for it; a model also takes a Skeletal
 * Animation track over its own animation (`animate`, null to give it back).
 */
export type BoundActor = {
  actor: Actor
  object: Object3D
  animate?: (input: SequencedAnimation | null) => void
}

const materialsOf = (object: Object3D) => {
  if (!isMesh(object)) return []
  return Array.isArray(object.material) ? object.material : [object.material]
}

// A light actor's object is the engine light itself (`buildBody`).
const lightOf = ({ actor, object }: BoundActor) =>
  actor.kind === 'light' ? (object as Light) : null

/** One property's channels written on the object; a channel with no key keeps the actor's value. */
function applyProperty(bound: BoundActor, property: TrackProperty, values: ChannelValues): void {
  const { actor, object } = bound
  switch (property) {
    case 'transform': {
      const { position, rotation, scale } = actor.transform
      const own = [...position, ...rotation, ...scale]
      const at = (index: number) => values[index] ?? own[index] ?? 0
      object.position.set(at(0), at(1), at(2))
      object.rotation.set(at(3) * DEG, at(4) * DEG, at(5) * DEG)
      object.scale.set(at(6), at(7), at(8))
      return
    }
    case 'visible': {
      const shown = values[0]
      object.visible = shown === undefined ? actor.visible : shown >= 0.5
      return
    }
    case 'lightIntensity': {
      const light = lightOf(bound)
      const intensity = values[0]
      if (light && actor.kind === 'light')
        light.intensity = Math.max(0, intensity ?? actor.intensity)
      return
    }
    // Packed rather than `#rrggbb`: a colour keyed every frame builds no string to parse back.
    case 'lightColor': {
      const light = lightOf(bound)
      if (light && actor.kind === 'light') light.color.setHex(packedOfChannels(values, actor.color))
      return
    }
    case 'materialColor': {
      if (actor.kind !== 'mesh') return
      const colour = packedOfChannels(values, actor.material.color)
      for (const material of materialsOf(object)) material.color.setHex(colour)
      return
    }
    // A camera's lens is read by the camera cut that puts it on air (`cutLens`).
    case 'fov':
      return
    // A particle effect's track: a key at 1 activates, at 0 deactivates; no key leaves it to play.
    case 'active': {
      const on = values[0]
      const effect = effectAt(object)
      if (on !== undefined && effect) {
        if (on >= 0.5) effect.activate()
        else effect.deactivate()
      }
      return
    }
  }
}

/** Every track of the frame written on its actor; an actor not in the scene is passed over. */
export function applyFrame(frame: SequenceFrame, bound: (actorId: string) => BoundActor | null) {
  for (const binding of frame.bindings) {
    const target = bound(binding.actorId)
    if (!target) continue
    for (const [property, values] of Object.entries(binding.values)) {
      // `as`: `Object.entries` widens the keys of `Partial<Record<TrackProperty, …>>` to string.
      if (values) applyProperty(target, property as TrackProperty, values)
    }
  }
}

/**
 * Each bound model's Skeletal Animation track handed to it at the frame's head, and the models
 * animated at the frame before but no more given back their own. Answers those it animated.
 */
export function animateFrame(
  frame: SequenceFrame,
  bound: (actorId: string) => BoundActor | null,
  before: ReadonlySet<string>,
): Set<string> {
  const now = new Set<string>()
  for (const binding of frame.bindings) {
    if (!binding.animation) continue
    const target = bound(binding.actorId)
    if (!target?.animate) continue
    target.animate(binding.animation)
    now.add(binding.actorId)
  }
  for (const id of before) if (!now.has(id)) bound(id)?.animate?.(null)
  return now
}

/** The object as the scene file has it again: what the editor puts back when a preview ends. */
export function restoreActor(bound: BoundActor): void {
  const { actor, object } = bound
  applyTransform(object, actor.transform)
  object.visible = actor.visible
  const light = lightOf(bound)
  if (light && actor.kind === 'light') {
    light.intensity = actor.intensity
    light.color.set(actor.color)
  }
  if (actor.kind === 'mesh')
    for (const material of materialsOf(object)) material.color.set(actor.material.color)
  if (actor.kind === 'particleEffect') {
    const effect = effectAt(object)
    if (actor.autoActivate === false) effect?.deactivate()
    else effect?.activate()
  }
}

const round = (value: number) => Math.round(value * 10_000) / 10_000

/**
 * What the object shows now, one number per channel — what « Add key » keys, as a sequencer keys the
 * actor as it stands in the viewport. Without an object (no viewport), the scene file's values.
 */
export function currentValues(property: TrackProperty, actor: Actor, object: Object3D | null) {
  switch (property) {
    case 'transform': {
      if (!object) {
        const { position, rotation, scale } = actor.transform
        return [...position, ...rotation, ...scale]
      }
      const { position: p, rotation: r, scale: s } = object
      return [p.x, p.y, p.z, r.x / DEG, r.y / DEG, r.z / DEG, s.x, s.y, s.z].map(round)
    }
    case 'visible':
      return [(object ? object.visible : actor.visible) ? 1 : 0]
    case 'lightIntensity': {
      if (actor.kind !== 'light') return [0]
      const light = object ? lightOf({ actor, object }) : null
      return [light ? light.intensity : actor.intensity]
    }
    case 'lightColor': {
      if (actor.kind !== 'light') return [1, 1, 1]
      const light = object ? lightOf({ actor, object }) : null
      const colour = light ? light.color.getHex() : (packedColour(actor.color) ?? 0)
      return channelsOfPacked(colour).map(round)
    }
    case 'materialColor': {
      if (actor.kind !== 'mesh') return [1, 1, 1]
      const material = object ? materialsOf(object)[0] : undefined
      const colour = material ? material.color.getHex() : (packedColour(actor.material.color) ?? 0)
      return channelsOfPacked(colour).map(round)
    }
    case 'fov':
      return [actor.kind === 'camera' ? actor.fov : 60]
    case 'active': {
      const effect = object ? effectAt(object) : null
      if (effect) return [effect.active ? 1 : 0]
      return [actor.kind === 'particleEffect' && actor.autoActivate === false ? 0 : 1]
    }
  }
}

/**
 * The eye a cut looks through, posed where its camera actor stands, with its lens — the fov
 * track of that camera's binding when it has one. Null when the camera is not in the scene.
 */
function cutLens(
  engine: Engine,
  lens: Camera,
  frame: SequenceFrame,
  bound: (actorId: string) => BoundActor | null,
): Camera | null {
  const cut = frame.cut
  const target = cut ? bound(cut.cameraId) : null
  if (!cut || !target || target.actor.kind !== 'camera') return null
  const keyed = frame.bindings.find(binding => binding.actorId === cut.cameraId)?.values.fov?.[0]
  const eye = cameraFor(engine, lens, { ...lensOf(target.actor), fov: keyed ?? target.actor.fov })
  const { object } = target
  object.updateWorldMatrix(true, false)
  const position = object.getWorldPosition()
  const turn = object.getWorldQuaternion()
  eye.position.set(position.x, position.y, position.z)
  eye.quaternion.set(turn.x, turn.y, turn.z, turn.w)
  eye.updateMatrixWorld()
  return eye
}

/**
 * The world's eye lent to the camera cut on air, and given back between cuts and at the end: the
 * eye it drew through before the first cut is the one put back.
 */
export function createCutEye(engine: Engine, world: World) {
  let lens: Camera = engine.camera.perspective({ fov: 60 })
  let lent: Camera | null = null
  const giveBack = () => {
    if (lent && world.camera === lens) world.camera = lent
    lent = null
  }
  return {
    /** Looks through the frame's cut; null, and the eye given back, when none is on air. */
    show(frame: SequenceFrame, bound: (actorId: string) => BoundActor | null): Camera | null {
      const eye = cutLens(engine, lens, frame, bound)
      if (!eye) {
        giveBack()
        return null
      }
      lens = eye
      if (world.camera !== lens) {
        lent ??= world.camera
        world.camera = lens
      }
      return lens
    },
    giveBack,
  }
}

export type SequencePlayerHost = {
  engine: Engine
  world: World
  bound(actorId: string): BoundActor | null
  /** Puts an event on the game's bus (`game.emit`). */
  emit(event: string, data: unknown): void
  log: ScriptLog
  /** Where the sounds play: absent, the sequence is silent (a test, a page with no Web Audio). */
  sounds?: () => SequenceSounds
  /** Builds an actor the sequence carries (a spawnable) in the world; absent, none is built. */
  spawn?: (actor: Actor) => SpawnedActor | null
}

/** An actor a sequence built: bound as a scene's actor is, taken away when the sequence stops. */
export type SpawnedActor = BoundActor & { remove(): void }

/** The other sequences of the game, for the sub-sequences one plays, and the file it is. */
export type SequenceNesting = { lookup: SequenceLookup; path: string }

export type SequencePlayer = {
  readonly handle: SequenceHandle
  /**
   * Moves the head on and writes the frame it reached: by `dt` seconds, the game's step — or as
   * far as its sounds have played while they run, which a long frame clamped in `dt` does not stop.
   */
  step(dt: number): void
  /** The camera handed back: the game's own eye draws again. */
  dispose(): void
}

/**
 * One sequence of the game, on its own clock. It writes its actors only when its clock moves —
 * a paused sequence leaves them to the scripts — and lends the world its cut camera while one is
 * on air, giving the game's camera back between cuts and when it stops or ends. At the end the
 * actors keep their last pose (« Keep State »). The actors it carries (spawnables) are
 * built at its first play or seek and taken away by a stop. Its sub-sequences play inside it.
 */
export function createSequencePlayer(
  name: string,
  sequence: Sequence,
  host: SequencePlayerHost,
  nesting?: SequenceNesting,
): SequencePlayer {
  const { engine, world } = host
  const composed = nesting
    ? composeSequence(sequence, nesting.lookup, [nesting.path])
    : composeSequence(sequence, () => null)
  /** The spawnables standing in the world, built at the first play, taken away by a stop. */
  const spawned = new Map<string, SpawnedActor>()
  const bound = (actorId: string) => spawned.get(actorId) ?? host.bound(actorId)
  const spawnAll = () => {
    for (const actor of composed.spawns) {
      if (spawned.has(actor.id)) continue
      const made = host.spawn?.(actor)
      if (made) spawned.set(actor.id, made)
    }
  }
  const despawnAll = () => {
    for (const made of spawned.values()) made.remove()
    spawned.clear()
  }
  let time: Us = sequence.start
  let playing = false
  let loop = sequence.loop
  /**
   * The frame to write at the next step: a play or a seek asks for one. False at first — a
   * sequence nobody played leaves its actors and the camera alone.
   */
  let pending = false
  /** Where the next frame's events start from: just before the start when played from it. */
  let firedFrom: Us | null = null
  const eye = createCutEye(engine, world)
  const giveBack = eye.giveBack
  const finished = new Set<() => void>()
  const sounds = host.sounds?.() ?? null
  /** The game's own time, in milliseconds: its steps added up, what the clock counts without sound. */
  let stepped = 0
  const clock = createSequenceClock(
    () => sounds?.now() ?? null,
    () => stepped,
  )
  /** The models whose animation the sequence holds: given back when it stops. */
  let animated = new Set<string>()
  const letGo = () => {
    for (const id of animated) bound(id)?.animate?.(null)
    animated = new Set()
  }
  /** What a stop and a dispose both leave: nothing playing, the camera, models and spawns given back. */
  const halt = () => {
    playing = false
    giveBack()
    sounds?.stop()
    letGo()
    despawnAll()
  }
  const write = () => {
    const frame = composedFrameAt(composed, time)
    applyFrame(frame, bound)
    animated = animateFrame(frame, bound, animated)
    sounds?.sync(composed.audio, time, playing)
    eye.show(frame, bound)
  }

  const fire = (from: Us, to: Us) => {
    for (const event of eventsBetween(composed.events, from, to))
      host.emit(event.name, event.payload ?? null)
  }

  const finish = () => {
    playing = false
    write()
    giveBack()
    sounds?.stop()
    for (const listener of [...finished]) guarded(`${name}.onFinished`, listener, host.log)
    host.emit('SequenceFinished', { sequence: name })
  }

  const advance = () => {
    const from = firedFrom ?? time
    firedFrom = null
    const head = headAfter(sequence, clock.now(), loop)
    fire(from, head.wrapped || head.ended ? sequence.end : head.time)
    // Round the loop: what is played from the start fires its events too.
    if (head.wrapped) {
      fire(sequence.start - 1, head.time)
      clock.start(head.time)
    }
    time = head.time
    if (head.ended) finish()
  }

  const handle: SequenceHandle = {
    name,
    get playing() {
      return playing
    },
    get time() {
      return usToSeconds(time)
    },
    get duration() {
      return usToSeconds(sequence.end - sequence.start)
    },
    get loop() {
      return loop
    },
    set loop(value: boolean) {
      loop = Boolean(value)
    },
    play() {
      if (!playing) {
        // A finished sequence plays again from its start, as a sequence player does.
        if (time >= sequence.end) time = sequence.start
        // An event standing on the very frame the head starts from is heard too.
        firedFrom = time - 1
        clock.start(time)
      }
      spawnAll()
      playing = true
      pending = true
    },
    pause() {
      playing = false
      sounds?.stop()
    },
    stop() {
      halt()
      time = sequence.start
    },
    seek(at) {
      time = withinRange(sequence, sequence.start + secondsToUs(Number.isFinite(at) ? at : 0))
      clock.start(time)
      spawnAll()
      pending = true
    },
    onFinished(listener) {
      finished.add(listener)
      return () => void finished.delete(listener)
    },
  }

  return {
    handle,
    step(dt) {
      stepped += dt * 1000
      if (!playing) {
        if (!pending) return
        pending = false
        return write()
      }
      pending = false
      advance()
      // `finish` has written the last frame already, unless a listener played or sought since.
      if (!playing && !pending) return
      pending = false
      write()
    },
    dispose() {
      halt()
      finished.clear()
    },
  }
}
