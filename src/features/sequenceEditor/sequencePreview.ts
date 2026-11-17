import type { Object3D, Quaternion, Sequence as EngineSequence } from 'trillion3d'
import type { Viewport } from '@/engine/viewport'
import { actorsById, parentsFirst } from '@/model/hierarchy'
import type { Actor, Level } from '@/model/level'
import { filmCameraAsked, projectModules } from '@/engine/openProjectModules'
import { soundLoader } from '@/runtime/audio/pageContext'
import { worldAudio } from '@/runtime/audio/worldAudio'
import { createBlendCamera, shotBlends, type EasedShot } from '@/runtime/cutBlend'
import { ownedMaterials } from '@/runtime/ownedMaterials'
import { applyTransform } from '@/runtime/build'
import { posedActor } from '@/runtime/sequenceAim'
import { composedFrameAt, type ComposedSequence } from '@/runtime/sequenceCompose'
import { aimsOf, createCutCameras } from '@/runtime/sequenceCameras'
import {
  loopCountOf,
  modelWaits,
  specOf,
  type BoundActor,
  type ModelSource,
} from '@/runtime/sequenceSpec'
import { worldPace } from '@/runtime/sequencePace'
import { createSequenceVoices, soundKey } from '@/runtime/sequenceVoice'
import { sharedView } from '@/runtime/sequences'
import { sequenceViewportModel } from '@/features/animation/viewportAnimation'
import { writeLog } from '@/stores/editor'
import { runEach } from '@shared/collections'
import { messageOf } from '@shared/guards'
import { secondsToUs, usToSeconds, type Us } from '@shared/domain/time'
import { nextFrame } from '@/helpers/nextFrame'
import { editorAssets } from '@/vfs/projectUrls'
import { boundObject } from './pickedSpawn'

/**
 * A Level Sequence previewed in its tab's view — of the scene's world, or of its own stage —, on the
 * engine's own sequence player: the document is compiled to the engine's sequence
 * (`sequenceSpec.ts`), which writes the frame under the head on the actors' engine objects — never
 * on the scene document, but seen in every view of that world; a binding whose actor the world
 * lacks plays nothing — and, while the cuts are locked, looks through the camera on air in
 * this view alone, blended over a shot's eases as the game blends them (`sharedView`). The actors
 * it carries (spawnables) stand in the world while it previews, drawn by this view alone. Ended,
 * the engine's sequence completes its tracks, which gives every object back as the scene file has
 * it; the preview takes its spawnables away and gives the view its own eye again. A spawnable its
 * Spawned track or its section limits is in the view only where the head stands inside them. A
 * camera that aims (`lookAt`, `follow`) stands, body and all, where its aim puts it.
 */
type PreviewFrame = {
  /** The sequence with its sub-sequences (`sequenceCompose.ts`). */
  composed: ComposedSequence
  time: Us
  level: Level
  lockCuts: boolean
  /** The transport's loop: the head goes round the playback range rather than stop at its end. */
  loop: boolean
  /** Whether the head runs: the engine plays it, the sounds with it. */
  playing: boolean
  /** Whether `time` is a head the engine told the transport: not a scrub. */
  fromEngine: boolean
  /** The sequence could not be made: playback stops. */
  onFailed(): void
  /** The head the engine reached while it plays, which the transport shows. */
  onHead(time: Us): void
  /** The head reached the end of the playback range, the transport not looping. */
  onEnd(time: Us): void
}

/** A spawnable standing in the view while a sequence that carries it is previewed. */
type Spawned = {
  /** The template it was built from. */
  actor: Actor
  /** What takes it out of the view, and away whole, its node destroyed. */
  standIn: ReturnType<Viewport['spawnPreview']>
  /** How many sequences, standing or being made, may bind it: none goes while one does. */
  holders: number
  /** The spawnable it hangs on (`parentId`), built before it; null at the view's root. */
  on: Spawned | null
}

/** What a compiled sequence was made from: any change of it makes it again. */
type Made = {
  composed: ComposedSequence
  lockCuts: boolean
  objects: readonly (Object3D | null)[]
  /** The animators of the models it animates: one rebuilt on the same object is not the same. */
  sources: readonly (ModelSource | null)[]
}

export function createSequencePreview(viewport: Viewport) {
  const { engine, world, sight } = viewport
  /** The camera on air while a shot eases, for the preview's life. */
  const blender = createBlendCamera(engine)
  /** What each sequence made lends its cuts through while they are locked: one at a time. */
  const views = sharedView(sight, blender)
  /**
   * The sounds, for the preview's life: a sequence made again while it plays (an edit) takes the
   * sounds over, kept by what each is (`soundKey`), instead of restarting the dialogue. None made
   * nor decoded while the project switches the audio off (`worldAudio`).
   */
  const audio = worldAudio(projectModules)
  const voices = createSequenceVoices(
    audio.context,
    soundLoader(editorAssets),
    text => writeLog('warning', 'engine', text),
    // Through the project's sound classes, as the game plays them.
    audio.input,
    // At the pace of the viewport's world, as the game's sounds are.
    worldPace(world),
    // Cut while the audio is off, started again where the clock says once it is back.
    audio.onSwitch,
  )
  const soundKeys = (composed: ComposedSequence): ReadonlySet<string> =>
    new Set(composed.audio.map(soundKey))
  /** What refused, said where the preview says why it fails: the Output Log. */
  const told = (error: unknown) =>
    writeLog('warning', 'engine', `Sequence preview: ${messageOf(error)}`)
  let wanted: PreviewFrame | null = null
  /** The engine's sequence and what it was made from; null until the first one is ready. */
  let current: {
    sequence: EngineSequence
    made: Made
    cameras: ReturnType<typeof createCutCameras>
    free: () => void
    /** The sounds it plays (`soundKey`). */
    sounds: ReadonlySet<string>
    /** Whether it was moved since it was made: a new one writes nothing until it is. */
    written: boolean
    /** The camera actors an aim moves (`aimsOf`), whose bodies stand where it puts them. */
    aiming: readonly string[]
    /** The scene its actors stand at rest in, as the last frame asked. */
    level: Level
  } | null = null
  /**
   * The last head known: the engine's, as it reported it, or the one this preview sought to. A
   * frame at another head is a scrub; a sequence just made stands there.
   */
  let head: Us | null = null
  /** Bumped by every build: an answer for an older one is let go. */
  let generation = 0
  /**
   * The build under way, or the one that failed (so the same input is not tried, and warned of,
   * every frame): what it was made from.
   */
  let attempt: { made: Made; state: 'building' | 'failed' } | null = null
  let scheduled = false
  /** A model loaded since the standing sequence was made: the next build makes it again. */
  let refreshing = false
  /** The spawnables standing in the view, each with the template it was built from. */
  const spawned = new Map<string, Spawned>()
  /** Built from a template the sequence no longer carries: taken away once no sequence binds it. */
  const stale = (one: Spawned) => spawned.get(one.actor.id) !== one
  /**
   * The object `id` binds in what `composed` plays: the stand-in of an actor it carries, else the
   * world's actor — an actor of the scene may share a carried one's id, its binding being that one's.
   */
  const objectFor = (composed: ComposedSequence, id: string): Object3D | null =>
    boundObject(
      viewport,
      id,
      composed.spawns.some(one => one.id === id),
    )
  const boundIn = (level: Level, composed: ComposedSequence) => (actorId: string) => {
    const spawn = composed.spawns.find(one => one.id === actorId)
    const actor = spawn ?? actorsById(level).get(actorId)
    const object = actor ? objectFor(composed, actorId) : null
    if (!actor || !object) return null
    // A stand-in's switch, which its Spawned track and its section write.
    const presence = spawn ? spawned.get(actorId)?.standIn.presence : undefined
    return { actor, object, ...(presence ? { presence } : {}) } satisfies BoundActor
  }

  const madeFrom = (frame: PreviewFrame): Made => ({
    composed: frame.composed,
    lockCuts: frame.lockCuts,
    objects: [...frame.composed.actorIds].map(id => objectFor(frame.composed, id)),
    sources: [...frame.composed.animatedIds].map(id => sequenceViewportModel(viewport, id)),
  })

  /** Whether `made` is still what the frame asks for, the scene's objects the same: no copy. */
  const matches = (made: Made | null, frame: PreviewFrame): boolean => {
    if (!made || made.composed !== frame.composed || made.lockCuts !== frame.lockCuts) return false
    let at = 0
    for (const id of frame.composed.actorIds)
      if (objectFor(frame.composed, id) !== made.objects[at++]) return false
    if (at !== made.objects.length) return false
    let animated = 0
    for (const id of frame.composed.animatedIds)
      if (sequenceViewportModel(viewport, id) !== made.sources[animated++]) return false
    return animated === made.sources.length
  }

  /**
   * The view holds the spawnables `spawns` says, each built again when its template changed — and
   * with the one it hangs on, to hang on the new one. One taken away leaves the view at once, and
   * goes whole, its node destroyed, once no sequence binds it any more — the one standing or one
   * still being made: each gives back what it found as it is let go, which it could not do on a
   * node gone. The old sequence plays on until the new one stands, on its spawnables out of the
   * view. Each goes on its own, a refusal told: the others still go, and the new ones still come,
   * each after the one it hangs on.
   */
  const respawn = (spawns: readonly Actor[]) => {
    const leaving = new Set<Spawned>()
    for (const actor of parentsFirst([...spawned.values()].map(one => one.actor))) {
      const one = spawned.get(actor.id)
      if (one && (!spawns.includes(one.actor) || (one.on !== null && leaving.has(one.on))))
        leaving.add(one)
    }
    for (const one of leaving) spawned.delete(one.actor.id)
    runEach(
      [...leaving],
      one => {
        if (one.holders === 0) one.standIn.remove()
        else one.standIn.detach()
      },
      told,
    )
    for (const actor of parentsFirst(spawns))
      if (!spawned.has(actor.id)) {
        const on = (actor.parentId && spawned.get(actor.parentId)) || null
        spawned.set(actor.id, { actor, standIn: viewport.spawnPreview(actor), holders: 0, on })
      }
  }

  /** A sequence, or a build, lets go of the spawnables it may bind: a stale one none binds goes,
   *  every one though one refuses (the first refusal thrown after). */
  const unhold = (held: Spawned[]) =>
    // Emptied: a second call lets go of nothing.
    runEach(held.splice(0), one => {
      one.holders -= 1
      if (one.holders === 0 && stale(one)) one.standIn.remove()
    })

  /**
   * Each body of `aiming` given back its own place — at rest, or as its tracks give it at `time`,
   * which a head that stands does not write again —: what its cut camera reads before `aim` moves
   * it. Out of the world (a stand-in its Spawned track leaves out), it is let be, and so is one the
   * handles drag (`heldByHandles`): it stands where the drag puts it, which the release reads.
   */
  const unaim = (
    composed: ComposedSequence,
    level: Level,
    aiming: readonly string[],
    time: Us | null,
  ) => {
    if (aiming.length === 0) return
    // Their places alone, read each frame the head runs: not the whole sequence.
    const frame =
      time === null
        ? null
        : composedFrameAt(
            composed,
            time,
            (actorId, track) => track.property === 'transform' && aiming.includes(actorId),
          )
    const bound = boundIn(level, composed)
    for (const id of aiming) {
      const body = bound(id)
      if (!body?.object.parent || viewport.heldByHandles(body.object)) continue
      const values = frame?.bindings.find(one => one.actorId === id)?.values
      applyTransform(body.object, posedActor(body.actor, values).transform)
    }
  }

  /** The turn of what a body hangs under, read into rather than made each frame; made at the first. */
  let turn: Quaternion | null = null
  /**
   * Each body of `aiming` where its cut camera stands now — as the reference moves the camera actor
   * its tracking aims —, in the frame of what it hangs under: seen in the view not locked on the
   * cuts, held and dragged from there; one the handles drag stays under them.
   */
  const aim = (
    composed: ComposedSequence,
    aiming: readonly string[],
    cameras: ReturnType<typeof createCutCameras>,
  ) => {
    for (const id of aiming) {
      const object = objectFor(composed, id)
      const parent = object?.parent
      const camera = cameras.camera(id)
      if (!object || !parent || !camera || viewport.heldByHandles(object)) continue
      cameras.follow(camera)
      parent.updateWorldMatrix(true, false)
      object.position.copy(camera.position)
      parent.worldToLocal(object.position)
      object.quaternion
        .copy(camera.quaternion)
        .premultiply(parent.getWorldQuaternion((turn ??= engine.math.quaternion())).invert())
    }
  }

  /** Lets the engine's sequence go: its tracks complete, every object is the file's again. Forgotten
   *  first, so none stands disposed to be moved; then what it holds, though one refuses — told. The
   *  bodies its aims moved go back to rest first: what its tracks write, it gives back. */
  const letGo = () => {
    const gone = current
    if (!gone) return
    current = null
    runEach(
      [
        () => unaim(gone.made.composed, gone.level, gone.aiming, null),
        () => gone.sequence.dispose(),
        gone.free,
      ],
      step => step(),
      told,
    )
  }

  const build = async (frame: PreviewFrame, made: Made) => {
    const mine = ++generation
    attempt = { made, state: 'building' }
    /** Still the build asked for, none newer having replaced it. */
    const stands = () => mine === generation
    /** The build could not make its sequence: remembered, so the same input is not tried again. */
    const failed = (error: unknown) => {
      voices.keepOnly(current?.sounds ?? new Set())
      // A build another has replaced is no one's failure: it is not remembered, nor told.
      if (!stands()) return
      attempt = { made, state: 'failed' }
      told(error)
      // Nothing plays: the transport stops as it does on Stop, rather than run on a frozen head.
      wanted?.onFailed()
    }
    // The cuts' lenses are the engine's film camera, fetched apart from it: none is made nor read
    // before it is in — a tab reopened at start builds before it came.
    try {
      await filmCameraAsked(engine)
    } catch (error) {
      return failed(error)
    }
    if (!stands()) return
    const bound = boundIn(frame.level, frame.composed)
    const cameras = createCutCameras(engine, bound, frame.composed)
    /** The engine's sequence once made, and its shots where one eases: what its blends read. */
    let played: EngineSequence | null = null
    let eased: readonly EasedShot[] | null = null
    const blendAt = shotBlends(camera => cameras.follow(camera))
    const last = usToSeconds(frame.composed.sequence.end)
    const lent = frame.lockCuts ? views.lend() : null
    lent?.blendBy(() => (played && eased ? blendAt(eased, played.time, last) : null))
    const offs: (() => void)[] = []
    // Bound as the build starts (`specOf` reads its actors at once): none of them goes before it.
    const held = [...spawned.values()]
    for (const one of held) one.holders += 1
    /**
     * All a build holds, let go — what it listens to, its cameras and the spawnables it may bind
     * (the sounds outlive it) —, once its sequence gave back what it found: each though one refuses.
     */
    const free = () =>
      runEach([...offs, () => cameras.dispose(), () => unhold(held)], step => step())
    /** What it holds went to the sequence that stands (`current`), which lets it go. */
    let handed = false
    // From the hold on, whatever throws lets go of what the build holds (`finally`).
    try {
      /** The view's markers, walked once per build rather than on each frame. */
      const hidden = viewport.markers()
      let late = false
      /** The models still loading: the sequence is made again once one has. */
      const waiting = modelWaits(
        id => sequenceViewportModel(viewport, id),
        () => {
          // Only if this build is still the one asked for; before it stands, once it does.
          if (!stands()) return
          if (current?.made === made) {
            refreshing = true
            rebuild()
          } else late = true
        },
      )
      offs.push(waiting.release)
      // A mesh its material tracks write wears its own copy of its file while it is previewed:
      // the scene's other wearers keep the shared one. The next build takes it over, the copy
      // never made twice.
      const owned = ownedMaterials()
      offs.push(owned.release)
      const spec = await specOf(frame.composed, {
        bound,
        camera: id => {
          const camera = cameras.camera(id)
          if (camera) camera.hidden = hidden
          return camera
        },
        completion: 'restore',
        // Lent to this view alone: the scene's own tab keeps its eye.
        ...(lent ? { view: lent, eased: (shots: readonly EasedShot[]) => (eased = shots) } : {}),
        model: waiting.model,
        voice: sound =>
          voices.voice(sound.path, sound.group ?? null, sound.loop === true, soundKey(sound)),
        ownMaterial: owned.own,
      })
      // Held on its last frame at the end: the view shows the pose the head stopped on.
      const sequence = await engine.animation.sequence(world.scene, { ...spec, pauseAtEnd: true })
      played = sequence
      if (!stands()) {
        sequence.dispose()
        voices.keepOnly(current?.sounds ?? new Set())
        return
      }
      // The old one first: it gives back what it found, which the new one then finds. What it
      // refused is told, and the new one stands all the same.
      letGo()
      // Every spawnable back in the view: the old one may have left one out that nothing limits
      // now, and the new one writes only those a section or a Spawned track limits.
      for (const one of held) one.standIn.presence.spawned = true
      const sounds = soundKeys(frame.composed)
      const aiming = [...aimsOf(frame.composed).keys()]
      current = {
        sequence,
        made,
        cameras,
        free,
        sounds,
        written: false,
        aiming,
        level: frame.level,
      }
      handed = true
      // Each focus plane where its cut focuses as the head plays: keyed, tracked on air.
      viewport.lendFocus(cameras.madeFor)
      offs.push(
        sequence.onFinished(() => {
          // Paused at its end or ended: the head is where it stopped either way.
          head = secondsToUs(sequence.time)
          wanted?.onEnd(head)
        }),
      )
      voices.keepOnly(sounds)
      attempt = null
      if (late) {
        refreshing = true
        rebuild()
      }
    } catch (error) {
      failed(error)
    } finally {
      if (stands() && attempt?.state === 'building') attempt = null
      if (!handed) free()
    }
  }

  /** The engine's sequence made to say what the frame asks: the head, playing or not. */
  const apply = (frame: PreviewFrame) => {
    if (!current) return
    const { sequence } = current
    // A sequence just made writes nothing until it is moved (only `seek`, `pause` and `update`
    // write): it is moved once to the head, if the frame leaves it where it stands.
    const fresh = !current.written
    current.written = true
    current.level = frame.level
    // Read by the engine at the end of the range: a toggle while it plays makes nothing again.
    sequence.loopCount = loopCountOf(frame.loop)
    if (frame.playing) {
      // A head the engine told, handed back by the store a frame late, is not a scrub. A sequence
      // just made stands where the old one was when it was let go, not where the store was.
      if (!sequence.playing || !frame.fromEngine) {
        const at = !sequence.playing && frame.fromEngine && head !== null ? head : frame.time
        sequence.seek(usToSeconds(at))
        head = at
        if (!sequence.playing) sequence.play()
      }
    } else {
      if (sequence.playing) sequence.pause()
      if (fresh || (frame.time !== head && frame.time !== secondsToUs(sequence.time))) {
        sequence.seek(usToSeconds(frame.time))
        head = frame.time
      }
    }
    world.invalidate()
  }

  /** Makes the sequence again if what it was made from changed — at most once a frame. */
  const rebuild = () => {
    if (scheduled) return
    scheduled = true
    nextFrame(() => {
      scheduled = false
      const frame = wanted
      if (!frame) return
      // A build that did not happen (one under way, one that failed) leaves the view as it is.
      // Whatever else refuses on the way is told, never left to an unheard rejection.
      void makeIfStale(frame)
        .then(made => made && wanted && apply(wanted))
        .catch(told)
    })
  }

  /** Makes the sequence the frame asks for if it is not made; whether the view is to be written. */
  const makeIfStale = async (frame: PreviewFrame): Promise<boolean> => {
    respawn(frame.composed.spawns)
    // What is being made, and what failed to be made, is not made again: the view stays as it is,
    // the last sequence that was good shown (the failure told once, by the build).
    if (matches(attempt?.made ?? null, frame)) return false
    // What stands is not, unless a model it waited for has loaded since.
    if (!refreshing && matches(current?.made ?? null, frame)) return true
    refreshing = false
    await build(frame, madeFrom(frame))
    return true
  }

  // Before each drawn frame: the head the engine moved is told to the transport, and the view
  // goes through the camera on air. One preview per view, for that view's life (`dispose`).
  const unhook = world.beforeFrame(drawn => {
    if (!wanted || !current) return
    const { sequence } = current
    // The head is told whether or not the sequence is about to be made again: the old one plays on
    // until the new one stands, and the transport follows it, or the new one would be seeked back
    // to the head the transport stopped at.
    if (sequence.playing) {
      head = secondsToUs(sequence.time)
      wanted.onHead(head)
    }
    // The scene rebuilt an object: the sequence is made again on the new one — unless that was
    // tried and failed, and the last good one stays until what is asked changes.
    const failed = attempt?.state === 'failed' && matches(attempt.made, wanted)
    if (!failed && (refreshing || !matches(current.made, wanted))) return rebuild()
    // The cut cameras stand where their actors are now, moved by hand or by the scene, and a blend
    // between two of them, or the eye, where they stand. A look at and a focus ease while the head
    // runs; at a head that stands — a scrub, a pause —, they show where they would have gone.
    const seconds = wanted.playing ? drawn.delta : Number.POSITIVE_INFINITY
    const { composed } = current.made
    unaim(composed, current.level, current.aiming, secondsToUs(sequence.time))
    current.cameras.tick(seconds)
    current.cameras.follow(sight.camera)
    views.blend()
    aim(composed, current.aiming, current.cameras)
    // The world's depth of field takes the focus of the camera on air, where it stands now.
    viewport.focusThrough(sight.camera, seconds)
    const throughCut = current.cameras.has(sight.camera) || blender.is(sight.camera)
    viewport.setHandlesAside(wanted.lockCuts && throughCut)
  })

  return {
    show(frame: PreviewFrame) {
      wanted = frame
      // The same sequence, another head: no wait. Anything else is made again, once a frame.
      if (matches(current?.made ?? null, frame)) apply(frame)
      else rebuild()
    },
    /** The objects as the scene file has them, and the editor's own eye: every step though one
     *  refuses, each refusal told. */
    end() {
      wanted = null
      generation++
      attempt = null
      head = null
      refreshing = false
      runEach(
        [
          letGo,
          () => voices.stopAll(),
          () => respawn([]),
          () => viewport.setHandlesAside(false),
          () => viewport.focusThrough(null, 0),
          () => viewport.lendFocus(null),
          () => world.invalidate(),
        ],
        step => step(),
        told,
      )
    },
    /** Its view gone, it stops hearing the frames of the scene's world, which outlives it. */
    dispose() {
      unhook()
      blender.dispose()
    },
  }
}

export type SequencePreview = ReturnType<typeof createSequencePreview>
