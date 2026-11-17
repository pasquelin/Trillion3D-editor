import type { SequenceHandle } from '@game'
import type { Camera, Object3D, Sequence as EngineSequence, SequenceView, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { parentsFirst } from '@/model/hierarchy'
import type { Actor } from '@/model/level'
import type { EventThen, Sequence } from '@/model/sequence'
import { usToSeconds } from '@shared/domain/time'
import { messageOf } from '@shared/guards'
import { clamp } from '@shared/numeric'
import { listeners } from '@/helpers/listeners'
import { shotBlends, type EasedShot, type ShotBlend } from './cutBlend'
import { guarded, type ScriptLog } from './scripting'
import { createCutCameras } from './sequenceCameras'
import { onFirstBuild } from './materialFiles'
import { ownedMaterials } from './ownedMaterials'
import { composeSequence, type ComposedSequence, type SequenceLookup } from './sequenceCompose'
import { soundKey, type SequenceVoices } from './sequenceVoice'
import {
  isThenKey,
  keyedWaits,
  loopCountOf,
  modelWaits,
  ONCE,
  specOf,
  type BoundActor,
  type ModelSource,
  type Presence,
  type SequencePlayback,
} from './sequenceSpec'

/**
 * A sequence played on engine objects — a Level Sequence player, on the engine's own
 * (`animation.sequence`): `sequenceSpec.ts` turns the document into what the engine plays, and
 * the engine's frames move its head, write its tracks, tell its events and sound its voices.
 * Nothing here knows React or the editor: it ships in the exported player.
 */

export type SequencePlayerHost = {
  engine: Engine
  world: World
  /**
   * What the cuts lend their cameras to: the world, through what hears each camera put on air
   * (the session's, which tells the player's rig); absent, the world itself.
   */
  view?: SequenceView
  bound(actorId: string): BoundActor | null
  /** What a model's Skeletal Animation track plays on; null for an actor that is no model. */
  model(actorId: string): ModelSource | null
  /** Puts an event on the game's bus (`game.emit`). */
  emit(event: string, data: unknown): void
  log: ScriptLog
  /** Where the sounds play: absent, the sequence is silent (a test, a page with no Web Audio). */
  voices?: () => SequenceVoices
  /**
   * Builds an actor the sequence carries (a spawnable) in the world, hung on `parent` — the object
   * of the actor it hangs under, on its mount — or at the scene's root; absent, none is built.
   */
  spawn?: (actor: Actor, parent: Object3D | null) => SpawnedActor | null
}

/**
 * An actor a sequence built: bound as a scene's actor is, in the world or out of it as its Spawned
 * track and its section say (`presence`), taken away when the sequence stops.
 */
type SpawnedActor = BoundActor & { presence: Presence; remove(): void }

/** The other sequences of the game, for the sub-sequences one plays, and the file it is. */
type SequenceNesting = { lookup: SequenceLookup; path: string }

type PlayerOptions = {
  nesting?: SequenceNesting
  /**
   * What the engine plays, made at the first play or seek from what the sequence moves, spawns and
   * writes (`composed`, its sub-sequences nested), where it asks more work — a Player binding's
   * keys carried into the avatar's frame; absent, the sequence as given.
   */
  played?: (composed: ComposedSequence) => ComposedSequence
  playback?: SequencePlayback
  /**
   * Does what an event says the game does then (`SequenceEvent.then`), as the head passes it,
   * with the event's name; absent, nothing: the bus is told of the event alone.
   */
  follow?: (then: EventThen, event: string) => void
  /**
   * The camera the play this one replaces gives back, its cut left on air for this one: once its
   * sequence is made it writes where its head stands, its own cut taking the view, and gives this
   * camera back where it puts none — as a sequence made again hands its cut on (`remake`).
   */
  handedOn?: Camera | null
  /**
   * Gives back the materials of their own the play this one replaces kept on (`keepMaterials`):
   * called once this one has put its own on — as its camera goes back (`handBack`) —, or as it is
   * let go first.
   */
  handedMaterials?: () => void
}

/**
 * How a play goes: begun by `play`, then finished at its end or by `finish`, or stopped — by
 * `stop`, or as its sequence could not be made.
 */
type PlayCourse = 'started' | 'finished' | 'stopped'

export type SequencePlayer = {
  readonly handle: SequenceHandle
  /**
   * Writes the frame again where it stands, `seconds` after the last: the engine's frames write a
   * sequence before the game's scripts and rig, and a bound actor and the cut camera are the
   * sequence's to leave — the camera aimed last, where its targets ended the frame.
   */
  rewrite(seconds: number): void
  /**
   * Skipped: its head runs to its end, telling the events it passes, and the play ends as if it
   * had finished, a loop too, a paused one as well. Nothing while no play runs.
   */
  finish(): void
  /**
   * Plays on from `into` seconds into its range — a play the game carried over a change of scene
   * —, paused there unless `playing`: a play begun, the events standing exactly there not told
   * again where the play it carries on had told them (`told`).
   */
  resume(into: number, playing: boolean, told: boolean): void
  /**
   * Whether the events standing exactly on its head were told: the engine's head swept there,
   * rather than a seek, a stop or its making left it there unswept.
   */
  told(): boolean
  /** Whether a keyed transform track of it moves the actor `id`, a sub-sequence's included. */
  moves(actorId: string): boolean
  /**
   * The blend its cuts ask at its head (`shotBlends`), the cameras it names standing where their
   * actors are; null where no shot eases there.
   */
  blend(): ShotBlend | null
  /** Hears each play begin and end (`PlayCourse`): a pause neither ends nor begins one. */
  onCourse(listener: (course: PlayCourse) => void): () => void
  /** The sequence let go: the camera handed back, the sounds silenced, the spawns taken away. */
  dispose(): void
  /**
   * Its meshes' materials of their own kept on past its `dispose`, the call it answers giving them
   * back: the play replacing it calls it once it has put its own on (`handedMaterials`), so that a
   * mesh never shows its file's build between the two plays.
   */
  keepMaterials(): () => void
}

/**
 * One sequence of the game: the engine's sequence, made on the first play or seek — its model
 * clips are read on demand — and every call before that kept in order. A paused sequence leaves
 * its actors to the scripts. It lends the world its cut camera while one is on air, giving the
 * game's camera back between cuts and when it stops or ends. At the end the actors keep their
 * last pose (« Keep State »). The actors it carries (spawnables) are built at its first play or
 * seek, in the world from then as their Spawned tracks and sections say, and taken away by a stop.
 * Its sub-sequences play inside it. It plays as `playback` says — a sequence player's settings —,
 * once at the clock's pace without.
 */
export function createSequencePlayer(
  name: string,
  sequence: Sequence,
  host: SequencePlayerHost,
  {
    nesting,
    played,
    playback = ONCE,
    follow,
    handedOn = null,
    handedMaterials,
  }: PlayerOptions = {},
): SequencePlayer {
  const { engine, world } = host
  const composed = nesting
    ? composeSequence(sequence, nesting.lookup, [nesting.path])
    : composeSequence(sequence, () => null)
  /** What the engine plays (`played`), made once, at the first build. */
  let playable: ComposedSequence | null = null
  /** The spawnables standing in the world, built at the first play, taken away by a stop. */
  const spawned = new Map<string, SpawnedActor>()
  const bound = (actorId: string) => spawned.get(actorId) ?? host.bound(actorId)
  const cameras = createCutCameras(engine, bound, composed)
  /**
   * The materials of their own its material tracks give the meshes they write, kept as long as the
   * player — a stop keeps what it wrote — and given back when it is let go.
   */
  const owned = ownedMaterials()
  /** Whether a play replacing it gives `owned` back, not its `dispose` (`keepMaterials`). */
  let ownedKept = false
  /** What the play it replaces kept on for it (`handedMaterials`), until `handBack` gives it. */
  let handed = handedMaterials ?? null
  /** The shots of the sequence made, where one eases: what its blends are read from. */
  let eased: readonly EasedShot[] | null = null
  /**
   * The head a remake found: its blends are read there while the sequence is made again, rather
   * than its shot put on air until the one made again stands.
   */
  let remadeAt: number | null = null
  const blendAt = shotBlends(camera => cameras.follow(camera))
  const voices = host.voices?.() ?? null
  const finished = listeners()
  const course = listeners<PlayCourse>()
  /** Whether a play runs: from `play` to its end, a skip or a stop. */
  let active = false
  /** Which play runs, or ran last: a skip waiting in the queue ends only the one it was asked of. */
  let plays = 0
  let loop = playback.loop
  let made: EngineSequence | null = null
  let disposed = false
  /** The models still loading: the sequence is made again once one has. */
  const waiting = modelWaits(host.model, () => remake())
  /**
   * The meshes a material track keys a field of that their material lacks, their file not built
   * yet: the sequence is made again once one is on (`awaitMaterial`).
   */
  const unbuilt = keyedWaits<Object3D>(() => remake())
  const awaitMaterial = (object: Object3D) =>
    unbuilt.wait(object, built => onFirstBuild(object, built))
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
   * Where the last seek, stop or making left the engine's head, its next sweep telling what stands
   * there; once the head stands elsewhere, a sweep took it there and told the events up to it.
   */
  let placed: number | null = null
  /**
   * What the calls waiting in the queue ask — whether it plays, where its head is — until the
   * engine's sequence has caught up; null when the queue is empty.
   */
  let pending: { playing: boolean; time: number | null } | null = null
  let queued = 0
  /** The calls in the order they came: each waits for the engine's sequence to exist. */
  let calls: Promise<void> = Promise.resolve()
  /** What the engine's sequence lends its cuts to (`host.view`, else the world). */
  const outer = host.view ?? world
  /**
   * Whether the sequence let go by a remake is giving its cut back, and the camera it gave back —
   * or the one the play this one replaces handed on (`handedOn`): kept from the view until the one
   * made has put its own cut on air or not, or until the player is let go.
   */
  let parking = false
  let parked: Camera | null = handedOn
  /**
   * The view the cuts are lent to. Made again, the sequence hands its cut on air to the one made
   * again — which reads the camera given back as the view's, and gives it back in its turn —
   * rather than put the game's camera on air while it is made, the character re-pointed at it.
   */
  const view: SequenceView = {
    get camera() {
      return parked ?? outer.camera
    },
    set camera(next: Camera) {
      if (parking) {
        parked = next
        return
      }
      parked = null
      outer.camera = next
    },
  }
  /**
   * The camera the sequence let go by a remake gave back, handed to the view now; and the materials
   * the play it replaces kept on, given back, its own put on in their place by now.
   */
  const handBack = () => {
    const back = parked
    parked = null
    if (back) outer.camera = back
    const materials = handed
    handed = null
    materials?.()
  }

  /**
   * Its cut cameras where their actors stand now: the one on air, and the one its view asks — under
   * a later play's cut, what that one's blend reads beneath its shot (`sharedView`).
   */
  const placeCuts = () => {
    cameras.follow(world.camera)
    const asked = view.camera
    if (asked !== world.camera) cameras.follow(asked)
  }

  // Parents first: what hangs under an actor it carries is built on that one, standing already —
  // or on the scene's actor a sequence player puts in that one's place (`castSequence`).
  const spawnAll = () => {
    for (const actor of parentsFirst(composed.spawns)) {
      if (spawned.has(actor.id)) continue
      const parent = actor.parentId ? (bound(actor.parentId)?.object ?? null) : null
      const built = host.spawn?.(actor, parent)
      if (built) spawned.set(actor.id, built)
    }
  }

  /**
   * Lets the engine's sequence go. Its cameras and its sounds, kept by key, are taken over by the
   * one made again, and the spawns stay: a cut camera still asked meanwhile — on air again as a
   * later play gives back — stands where its actor does.
   */
  const release = () => {
    // Forgotten first: one whose dispose throws is gone all the same, never played again.
    const old = made
    made = null
    old?.dispose()
  }

  /** The sequence let go with all it brought: the engine's, its cameras, sounds and spawns. */
  const teardown = () => {
    waiting.release()
    unbuilt.release()
    release()
    cameras.dispose()
    voices?.stopAll()
    for (const built of spawned.values()) built.remove()
    spawned.clear()
  }

  const build = async (): Promise<EngineSequence | null> => {
    if (disposed) return null
    spawnAll()
    playable ??= played?.(composed) ?? composed
    let shots: readonly EasedShot[] | null = null
    const spec = await specOf(playable, {
      bound,
      camera: cameras.camera,
      view,
      eased: told => (shots = told),
      completion: 'keep',
      model: waiting.model,
      voice: sound =>
        voices?.voice(sound.path, sound.group ?? null, sound.loop === true, soundKey(sound)) ??
        null,
      playback,
      ownMaterial: owned.own,
      awaitMaterial,
    })
    if (disposed) {
      teardown()
      return null
    }
    // The loop a script set on the handle before this first play wins over its player's.
    const next = await engine.animation.sequence(world.scene, {
      ...spec,
      loopCount: loopCountOf(loop),
    })
    if (disposed) {
      next.dispose()
      teardown()
      return null
    }
    eased = shots
    next.onEvent((event, payload, at) => {
      if (rewriting) return
      // A remake seeks to the head the old sequence told its events up to, and the next sweep
      // tells again what stands exactly on it: told once, a door opens once.
      if (silentAt !== null) {
        if (at === silentAt) return
        if (at > silentAt) silentAt = null
      }
      // A script that stopped the play on an earlier event of the same sweep ended this one too:
      // a stopped play tells nothing more.
      if (!active) return
      if (isThenKey(payload)) follow?.(payload, event)
      else host.emit(event, payload ?? null)
    })
    next.onFinished(ended)
    return next
  }

  /** Whether a play's end is being told: its listeners hear it before its course does. */
  let ending = false

  /**
   * The head reached its end, or a skip took it there: told once a play, whichever comes first.
   * Ended, the engine gives back what it wrote, unless it was asked to hold its last frame.
   */
  const ended = () => {
    if (!active) return
    active = false
    held = playback.pauseAtEnd
    ending = true
    finished.emit()
    host.emit('SequenceFinished', { sequence: name })
    endCourse()
  }

  /** The end's course told once: by `ended`, or by a dispose its listeners asked meanwhile. */
  const endCourse = () => {
    if (!ending) return
    ending = false
    course.emit('finished')
  }

  /** The play ends without finishing — a stop, a sequence that could not be made: told once. */
  const stopped = () => {
    if (!active) return
    active = false
    course.emit('stopped')
  }

  /** The engine's sequence made: one that cannot be ends the play, what it held given back. */
  const make = async (): Promise<EngineSequence | null> => {
    try {
      return await build()
    } catch (error) {
      stopped()
      throw error
    }
  }

  /** A task after the ones before it, a failure told rather than left to stop the rest. */
  const enqueue = (task: () => Promise<void>) => {
    queued += 1
    calls = calls
      .then(task)
      .catch(error => host.log('warning', `${name}: ${messageOf(error)}`))
      .finally(() => {
        queued -= 1
        if (queued > 0) return
        pending = null
        // The cut handed on by the play this one replaced, which none of its own took over —
        // its head between shots, its sequence not made, stopped first —: the camera goes back.
        handBack()
      })
  }

  /** Notes what a call asks, for the handle to answer until the queue has applied it. */
  const ask = (change: { playing?: boolean; time?: number }) => {
    pending = { playing: pending?.playing ?? made?.playing ?? false, time: pending?.time ?? null }
    if (change.playing !== undefined) pending.playing = change.playing
    if (change.time !== undefined) pending.time = change.time
  }

  /**
   * A call on the engine's sequence, made first where it is a play or a seek (`builds`); nothing,
   * nor anything built, once its turn comes and `wanted` says it is no longer asked.
   */
  const run = (call: (sequence: EngineSequence) => void, builds = true, wanted = () => true) =>
    enqueue(async () => {
      if ((!made && !builds) || !wanted()) return
      if (!made) {
        made = await make()
        if (made) placed = made.time
        // Taking on the cut of the play it replaces: written where its head stands at once, as a
        // remake seeks, its own cut on air in that one's place before the camera goes back.
        if (made && parked) made.seek(made.time)
      }
      if (made) {
        call(made)
        // It has written the scene: the cut cameras stand where their actors are.
        placeCuts()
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
      remadeAt = time
      try {
        parking = true
        try {
          release()
        } finally {
          parking = false
        }
        made = await make()
        // One stopped or ended is rebuilt silent: seeking it would write the scene, and take the
        // camera, with nobody to give them back.
        if (!made || !writes) return
        // Only a playing sequence told the events on its head: a seek tells none.
        silentAt = playing ? time : null
        made.seek(time)
        if (playing) made.play()
        placeCuts()
      } finally {
        remadeAt = null
        // The one made again put no cut on air where it stands, or letting the old one go failed:
        // the camera goes back now.
        handBack()
      }
    })
  }

  const handle: SequenceHandle = {
    name,
    get playing() {
      // What was last asked, until the queue has applied it.
      return pending?.playing ?? made?.playing ?? false
    },
    get time() {
      const asked = pending?.time ?? null
      if (asked !== null) return asked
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
      // Let go — replaced by a later play, its run over —: it plays nothing, nor ends again.
      if (disposed) return
      ask({ playing: true })
      if (!active) {
        active = true
        plays += 1
        course.emit('started')
      }
      const play = plays
      run(
        one => {
          // A skip ran its last lap down: the loop asked is its own again.
          one.loopCount = loopCountOf(loop)
          one.play()
          held = true
        },
        true,
        // Ended — by a skip waiting before it, a stop — or played again since: the play it was
        // asked of is over, and the engine's head another's.
        () => active && plays === play,
      )
    },
    pause: () => {
      ask({ playing: false })
      run(one => one.pause(), false)
    },
    stop: () => {
      ask({ playing: false, time: 0 })
      silentAt = null
      stopped()
      enqueue(async () => {
        held = false
        made?.stop()
        placed = made?.time ?? null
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
        placed = one.time
        held = true
      })
    },
    skip: () => player.finish(),
    onFinished: listener => finished.on(() => guarded(`${name}.onFinished`, listener, host.log)),
  }

  const player: SequencePlayer = {
    handle,
    // A step of no time writes the frame without moving the head; the events it would tell again
    // (a repeater is told at every update) are dropped. Only a sequence that writes the scene.
    rewrite(seconds) {
      cameras.tick(seconds)
      // No sequence made — never played, its first still building, or let go — nor one made again:
      // no camera of its own is on air or read, the many a game never plays costing nothing.
      if (!made && remadeAt === null) return
      // The head has moved off the one a remake sought to: its first sweep is over.
      if (silentAt !== null && made && made.time !== silentAt) silentAt = null
      if (composed.writes && made?.playing) {
        rewriting = true
        try {
          made.update(0)
        } finally {
          rewriting = false
        }
      }
      // The cut cameras stand where their actors ended the frame — one held where it stopped too,
      // on air again once a later play gives back.
      placeCuts()
    },
    finish() {
      if (!active) return
      const play = plays
      enqueue(async () => {
        // Stopped, skipped already — a second tap while the sequence was being made —, or played
        // again since: that play is over, and the head is another's to run.
        if (!active || plays !== play) return
        if (made) {
          // Its last lap: the head runs to the end as playing would, each event on the way told.
          made.loopCount = 0
          made.playTo(usToSeconds(sequence.end))
          // An event told on the way stopped the play, and may have begun another: what they
          // asked is queued after this, and ends nothing of a play begun since.
          if (!active || plays !== play) return
          // Ended here, as its end would: held there when its player asks, else its tracks done
          // and its camera given back. A playing head left to the engine's next frame would be
          // ended there again, a play begun meanwhile with it; a paused one the engine never ends
          // (docs/fr/ecarts-moteur.md).
          if (made.playing) made.pause()
          if (!playback.pauseAtEnd) made.stop()
          placeCuts()
        }
        // Whether the engine told its end on the way or not, the play has ended.
        ended()
      })
    },
    resume(into, playing, told) {
      handle.seek(into)
      // After the seek, before the play: its first sweep would tell what stands on that head again.
      if (told)
        enqueue(async () => {
          silentAt = made?.time ?? null
          placed = null
        })
      handle.play()
      if (!playing) handle.pause()
    },
    told() {
      if ((pending?.time ?? null) !== null) return false
      return made !== null && made.time !== placed
    },
    moves: actorId => composed.movedIds.has(actorId),
    blend() {
      const time = made?.time ?? remadeAt
      return eased && time !== null ? blendAt(eased, time, usToSeconds(sequence.end)) : null
    },
    onCourse: listener => course.on(listener),
    dispose() {
      disposed = true
      // A skip still waiting ends no play: the game it would tell is gone.
      active = false
      // Let go by a listener of its end — a script playing it again —: what follows its end is
      // done, and what it held given back, before nothing hears it any more; what it brought is
      // let go even when a listener of its course fails.
      try {
        endCourse()
      } finally {
        // A remake still making its sequence gives the camera back now, not once it is made: the
        // view may be another's by then.
        handBack()
        teardown()
        if (!ownedKept) owned.release()
        finished.clear()
        course.clear()
      }
    },
    keepMaterials() {
      ownedKept = true
      return owned.release
    },
  }
  return player
}
