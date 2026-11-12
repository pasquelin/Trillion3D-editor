import type { SequenceHandle } from '@game'
import type { Sequence as EngineSequence, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Actor } from '@/model/level'
import type { Sequence } from '@/model/sequence'
import { usToSeconds } from '@shared/domain/time'
import { messageOf } from '@shared/guards'
import { clamp } from '@shared/numeric'
import { listeners } from '@/helpers/listeners'
import { guarded, type ScriptLog } from './scripting'
import { createCutCameras } from './sequenceCameras'
import { composeSequence, type SequenceLookup } from './sequenceCompose'
import { soundKey, type SequenceVoices } from './sequenceVoice'
import { loopCountOf, modelWaits, specOf, type BoundActor, type ModelSource } from './sequenceSpec'

/**
 * A sequence played on engine objects — a Level Sequence player, on the engine's own
 * (`animation.sequence`): `sequenceSpec.ts` turns the document into what the engine plays, and
 * the engine's frames move its head, write its tracks, tell its events and sound its voices.
 * Nothing here knows React or the editor: it ships in the exported player.
 */

export type SequencePlayerHost = {
  engine: Engine
  world: World
  bound(actorId: string): BoundActor | null
  /** What a model's Skeletal Animation track plays on; null for an actor that is no model. */
  model(actorId: string): ModelSource | null
  /** Puts an event on the game's bus (`game.emit`). */
  emit(event: string, data: unknown): void
  log: ScriptLog
  /** Where the sounds play: absent, the sequence is silent (a test, a page with no Web Audio). */
  voices?: () => SequenceVoices
  /** Builds an actor the sequence carries (a spawnable) in the world; absent, none is built. */
  spawn?: (actor: Actor) => SpawnedActor | null
}

/** An actor a sequence built: bound as a scene's actor is, taken away when the sequence stops. */
type SpawnedActor = BoundActor & { remove(): void }

/** The other sequences of the game, for the sub-sequences one plays, and the file it is. */
type SequenceNesting = { lookup: SequenceLookup; path: string }

export type SequencePlayer = {
  readonly handle: SequenceHandle
  /**
   * Writes the frame again where it stands: the engine's frames write a sequence before the
   * game's scripts and rig, and a bound actor and the cut camera are the sequence's to leave.
   */
  rewrite(): void
  /** The sequence let go: the camera handed back, the sounds silenced, the spawns taken away. */
  dispose(): void
}

/**
 * One sequence of the game: the engine's sequence, made on the first play or seek — its model
 * clips are read on demand — and every call before that kept in order. A paused sequence leaves
 * its actors to the scripts. It lends the world its cut camera while one is on air, giving the
 * game's camera back between cuts and when it stops or ends. At the end the actors keep their
 * last pose (« Keep State »). The actors it carries (spawnables) are built at its first play or
 * seek and taken away by a stop. Its sub-sequences play inside it.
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
  const cameras = createCutCameras(engine, bound)
  const voices = host.voices?.() ?? null
  const finished = listeners()
  let loop = sequence.loop
  let made: EngineSequence | null = null
  let disposed = false
  /** The models still loading: the sequence is made again once one has. */
  const waiting = modelWaits(host.model, () => remake())
  /** Whether the sequence is to be made again: the models that loaded since come in one go. */
  let remaking = false
  /** Whether a frame is being written again: the events it would tell were told already. */
  let rewriting = false
  /**
   * Whether the sequence holds a frame it wrote: played or sought, not stopped, nor ended where it
   * lets go of what it wrote. Only such a sequence writes the scene when it is made again.
   */
  let held = false
  /**
   * The head a remake sought a playing sequence to: the old one told the events standing on it,
   * and the new one's first sweep would tell them again. Cleared once the head has moved on.
   */
  let silentAt: number | null = null
  /**
   * What the calls waiting in the queue ask — whether it plays, where its head is — until the
   * engine's sequence has caught up; null when the queue is empty.
   */
  let pending: { playing: boolean; time: number | null } | null = null
  let queued = 0
  /** The calls in the order they came: each waits for the engine's sequence to exist. */
  let calls: Promise<void> = Promise.resolve()

  const spawnAll = () => {
    for (const actor of composed.spawns) {
      if (spawned.has(actor.id)) continue
      const built = host.spawn?.(actor)
      if (built) spawned.set(actor.id, built)
    }
  }

  /** Lets the engine's sequence go with its cameras; its sounds, kept by key, are taken over by
   *  the one made again, and the spawns stay. */
  const release = () => {
    made?.dispose()
    made = null
    cameras.dispose()
  }

  /** The sequence let go with all it brought: the engine's, its cameras, sounds and spawns. */
  const teardown = () => {
    waiting.release()
    release()
    voices?.stopAll()
    for (const built of spawned.values()) built.remove()
    spawned.clear()
  }

  const build = async (): Promise<EngineSequence | null> => {
    if (disposed) return null
    spawnAll()
    const spec = await specOf(composed, {
      bound,
      camera: cameras.camera,
      view: world,
      completion: 'keep',
      model: waiting.model,
      voice: sound =>
        voices?.voice(sound.path, sound.group ?? null, sound.loop === true, soundKey(sound)) ??
        null,
    })
    if (disposed) {
      teardown()
      return null
    }
    // The loop a script set on the handle before this first play wins over the document's.
    const next = await engine.animation.sequence(world.scene, {
      ...spec,
      loopCount: loopCountOf(loop),
    })
    if (disposed) {
      next.dispose()
      teardown()
      return null
    }
    next.onEvent((event, payload, at) => {
      if (rewriting) return
      // A remake seeks to the head the old sequence told its events up to, and the next sweep
      // tells again what stands exactly on it: told once, a door opens once.
      if (silentAt !== null) {
        if (at === silentAt) return
        if (at > silentAt) silentAt = null
      }
      host.emit(event, payload ?? null)
    })
    next.onFinished(() => {
      // Ended, the engine gives back what it wrote, unless it was asked to hold its last frame.
      held = sequence.pauseAtEnd
      finished.emit()
      host.emit('SequenceFinished', { sequence: name })
    })
    return next
  }

  /** A task after the ones before it, a failure told rather than left to stop the rest. */
  const enqueue = (task: () => Promise<void>) => {
    queued += 1
    calls = calls
      .then(task)
      .catch(error => host.log('warning', `${name}: ${messageOf(error)}`))
      .finally(() => {
        queued -= 1
        if (queued === 0) pending = null
      })
  }

  /** Notes what a call asks, for the handle to answer until the queue has applied it. */
  const ask = (change: { playing?: boolean; time?: number }) => {
    pending = { playing: pending?.playing ?? made?.playing ?? false, time: pending?.time ?? null }
    if (change.playing !== undefined) pending.playing = change.playing
    if (change.time !== undefined) pending.time = change.time
  }

  /** A call on the engine's sequence, made first where it is a play or a seek (`builds`). */
  const run = (call: (sequence: EngineSequence) => void, builds = true) =>
    enqueue(async () => {
      if (!made && !builds) return
      made ??= await build()
      if (made) {
        call(made)
        // It has written the scene: the cut cameras stand where their actors are.
        cameras.follow(world.camera)
      }
    })

  /** The sequence made again where it stands — a model it waited for has loaded. */
  const remake = () => {
    // Several models loading in one tick make the sequence again once.
    if (remaking) return
    remaking = true
    enqueue(async () => {
      remaking = false
      if (disposed || !made) return
      const { time, playing } = made
      // `held` includes playing: a play holds the frame it writes.
      const writes = held
      release()
      made = await build()
      // One stopped or ended is rebuilt silent: seeking it would write the scene, and take the
      // camera, with nobody to give them back.
      if (!made || !writes) return
      // Only a playing sequence told the events on its head: a seek tells none.
      silentAt = playing ? time : null
      made.seek(time)
      if (playing) made.play()
      cameras.follow(world.camera)
    })
  }

  const handle: SequenceHandle = {
    name,
    get playing() {
      // What was last asked, until the queue has applied it.
      return pending?.playing ?? made?.playing ?? false
    },
    get time() {
      const asked = pending?.time
      if (asked !== null && asked !== undefined) return asked
      // From the start of its playback range, as `seek` takes it.
      return (made?.time ?? usToSeconds(sequence.start)) - usToSeconds(sequence.start)
    },
    get duration() {
      return usToSeconds(sequence.end - sequence.start)
    },
    get loop() {
      return loop
    },
    set loop(value: boolean) {
      loop = Boolean(value)
      if (made) made.loopCount = loopCountOf(loop)
    },
    play: () => {
      ask({ playing: true })
      run(one => {
        one.play()
        held = true
      })
    },
    pause: () => {
      ask({ playing: false })
      run(one => one.pause(), false)
    },
    stop: () => {
      ask({ playing: false, time: 0 })
      silentAt = null
      enqueue(async () => {
        held = false
        made?.stop()
        // What it spawned is gone with the stop, a build that spawned and failed too; the next
        // play builds it again.
        if (composed.spawns.length > 0) teardown()
      })
    },
    seek: at => {
      const into = Number.isFinite(at) ? at : 0
      ask({ time: clamp(into, 0, usToSeconds(sequence.end - sequence.start)) })
      silentAt = null
      run(one => {
        one.seek(usToSeconds(sequence.start) + into)
        held = true
      })
    },
    onFinished: listener => finished.on(() => guarded(`${name}.onFinished`, listener, host.log)),
  }

  return {
    handle,
    // A step of no time writes the frame without moving the head; the events it would tell again
    // (a repeater is told at every update) are dropped. Only a sequence that writes the scene.
    rewrite() {
      // The head has moved off the one a remake sought to: its first sweep is over.
      if (silentAt !== null && made && made.time !== silentAt) silentAt = null
      if (!composed.writes || !made?.playing) return
      rewriting = true
      try {
        made.update(0)
      } finally {
        rewriting = false
      }
      // The cut cameras stand where their actors ended the frame.
      cameras.follow(world.camera)
    },
    dispose() {
      disposed = true
      teardown()
      finished.clear()
    },
  }
}
