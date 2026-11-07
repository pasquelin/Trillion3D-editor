import type { Action, Clip, Mixer, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { ActorOf } from '@/model/level'
import type { AnimationGraph, AnimationLayer } from '@shared/domain/animationGraph'
import { CLIP_SPEED, type ClipSource } from '@shared/domain/sceneModel'
import { messageOf } from '@shared/guards'
import {
  advanceAnimator,
  clipKeyOf,
  freshAnimator,
  posedClipsOf,
  sourcesOf,
  type AnimatorState,
  type ParameterReading,
} from '../animationMachine'
import {
  advancePlayer,
  clipTime,
  IDLE_PLAYER,
  playClip,
  posesOf,
  stopClip,
  type ClipHappening,
  type ClipLengths,
  type ClipNotify,
  type ClipPlayerState,
  type ClipPose,
  type PlayOptions,
} from './clipPlayer'
import {
  createModelClips,
  type LoadedModelLike,
  type ModelClips,
  type MotionLibrary,
} from './modelClips'
import { sequencedPosesAt, type SequencedAnimation } from '../sequenceAnimation'
import type { MotionNotify } from './motion'
import { isMotionPath, motionNameOf } from './motionPath'

/**
 * What one model actor plays, as a skinned mesh component does: one clip or an animation
 * graph, and what a script asks of it on top —
 * a clip, a cross-fade, a forced state, a pause. It keeps the clock and hands the engine's mixer
 * the poses (`timeScale` 0, `time` set), the same in the editor's viewport, in play and in the
 * exported game.
 */

/** What a walking body is doing, as an animation graph reads it (ADS `WalkerReading`). */
export type WalkerReading = {
  /** Metres a second on the ground plane. */
  speed: number
  /** Metres a second along the body's facing, and to its right. */
  forward: number
  strafe: number
  grounded: boolean
  verticalSpeed: number
  /** Radians: the yaw the body's −Z points at. */
  facing: number
}

export type AnimationMode = 'asset' | 'graph'

/** The animation mode: the graph when the actor names one and asks for no single clip. */
export function animationModeOf(actor: ActorOf<'model'>): AnimationMode {
  return actor.animation?.mode ?? (actor.animator ? 'graph' : 'asset')
}

/**
 * Where a clip a document or a script names comes from: the model's own of that name, a project
 * file by its path, else AI Desktop Studio's library clip of that name.
 */
function clipSourceOf(clip: string, own: readonly string[]): ClipSource {
  if (own.includes(clip)) return { kind: 'embedded', name: clip }
  if (isMotionPath(clip)) return { kind: 'asset', assetId: clip, name: motionNameOf(clip) }
  return { kind: 'bundled', name: clip }
}

/** What a script reaches as `self.anim`. */
export type AnimControl = {
  readonly state: string
  readonly time: number
  readonly playing: boolean
  readonly clips: readonly string[]
  speed: number
  play(name: string, options?: PlayOptions): void
  crossfade(name: string, seconds: number, options?: PlayOptions): void
  stop(fade?: number): void
  pause(): void
  resume(): void
  seek(seconds: number): void
  set(param: string, value: number | boolean): void
}

export type ModelAnimatorDeps = {
  engine: Engine
  library: MotionLibrary
  readGraph(path: string): Promise<AnimationGraph>
  warn(text: string): void
  /** Puts an event on the game's bus; the editor's view hears none. */
  emit(event: string, data: Record<string, unknown>): void
  /** What it plays is set up (a clip read, a graph opened): a still view draws it. */
  changed?(): void
}

type Bound = {
  mixer: Mixer
  clips: ModelClips
  actions: Map<string, Action>
}

/** A loaded model, once `scene.load` has hung it under its actor's group. */
export function loadedIn(group: Object3D): LoadedModelLike | null {
  for (const child of group.children) {
    // Its clips checked just above: a LoadedModel.
    if ('animations' in child && Array.isArray(child.animations)) return child as LoadedModelLike
  }
  return null
}

const settingsKey = (actor: ActorOf<'model'>) =>
  JSON.stringify([actor.animation ?? null, actor.animator ?? null])

/**
 * Whether a clip shown at `before` seconds, then at `after`, passed a notify at `at` — round its
 * loop's end too. A step further than the fastest rate could carry it in `dt` is a jump, which
 * passes none; a slot shown for the first time passes those it has played through since its start.
 */
export function passedNotify(
  before: number | undefined,
  after: number,
  at: number,
  length: number,
  dt: number,
): boolean {
  const reach = dt * CLIP_SPEED.max + 1e-6
  if (before === undefined) return after <= reach && at <= after
  const forward = after >= before ? after - before : length - before + after
  if (forward <= 0 || forward > reach) return false
  return after >= before ? at > before && at <= after : at > before || at <= after
}

export type ModelAnimator = ReturnType<typeof createModelAnimator>

export function createModelAnimator(
  initial: ActorOf<'model'>,
  group: Object3D,
  deps: ModelAnimatorDeps,
) {
  let actor = initial
  let key = settingsKey(actor)
  let bound: Bound | null = null
  /** Bumped by every new configuration: an answer for an older one is dropped. */
  let generation = 0
  let player: ClipPlayerState = IDLE_PLAYER
  let layer: AnimationLayer | null = null
  let machine: AnimatorState | null = null
  /** In graph mode, a clip a script plays over the graph until it stops it. */
  let override = false
  let graphPaused = false
  let asked: { forced?: string; letGo?: boolean } = {}
  let speed = 1
  let shown: readonly ClipPose[] = []
  let notifies: ClipNotify[] = []
  const labels = new Map<string, string>()
  const custom: Record<string, number | boolean> = {}
  /** What the built-in parameters remember from the step before. */
  const walked = { grounded: true, airborne: 0, facing: 0 }
  /** A Level Sequence's Skeletal Animation track, laid over what the actor plays itself. */
  let sequenced: SequencedAnimation | null = null
  /** The second and later instances of a clip shown twice at once: one engine action each. */
  const twins = new Map<string, Clip>()
  /** The notifies a motion file carries in itself (`motionGlb.ts`), by clip key, once read. */
  const fileNotifies = new Map<string, readonly MotionNotify[]>()
  /** Where each slot stood at the step before: what tells the notifies it passed since. */
  const lastTimes = new Map<string, number>()

  const warn = (text: string) => deps.warn(`${actor.name}: ${text}`)

  /** A motion file's own notifies, read once a clip of it is named; a model's own clips have none. */
  const learnNotifies = (source: ClipSource, key: string) => {
    if (source.kind === 'embedded' || fileNotifies.has(key)) return
    fileNotifies.set(key, [])
    const motion =
      source.kind === 'asset'
        ? deps.library.asset(source.assetId)
        : deps.library.bundled(source.name)
    motion
      .then(read => fileNotifies.set(key, read.clips[source.clipIndex ?? 0]?.notifies ?? []))
      .catch(() => fileNotifies.delete(key))
  }

  const sourceOf = (clip: string) => {
    const source = clipSourceOf(clip, bound?.clips.own ?? [])
    const key = clipKeyOf(source)
    labels.set(key, clip)
    learnNotifies(source, key)
    return source
  }
  const keyOfClip = (clip: string) => clipKeyOf(sourceOf(clip))

  /** A notify on the game's bus: under its own name, and as the `AnimationEvent` naming it. */
  const announce = (name: string, detail: Record<string, unknown>) => {
    deps.emit(name, detail)
    deps.emit('AnimationEvent', { ...detail, event: name })
  }

  /** The actor's notifies, by the key of the clip each belongs to. */
  const readNotifies = () =>
    (actor.animation?.notifies ?? []).map(one => ({
      clip: clipKeyOf(sourceOf(one.clip)),
      at: one.at,
      name: one.name,
    }))

  const configure = () => {
    const made = ++generation
    player = IDLE_PLAYER
    layer = null
    machine = null
    override = false
    asked = {}
    const clips = bound?.clips
    if (!clips) return
    notifies = readNotifies()
    if (animationModeOf(actor) === 'asset') {
      const settings = actor.animation
      if (!settings?.clip) return
      const source = sourceOf(settings.clip)
      void clips.resolve(source).then(clip => {
        if (!clip || made !== generation) return
        player = playClip(IDLE_PLAYER, clipKeyOf(source), {
          loop: settings.loop ?? true,
          rate: settings.playRate ?? 1,
          start: settings.start ?? 0,
        })
        if (settings.playing === false) player = { ...player, paused: true }
        deps.changed?.()
      })
      return
    }
    const path = actor.animator?.graph
    if (!path) return
    void deps
      .readGraph(path)
      .then(async graph => {
        const first = graph.layers[0]
        if (!first || made !== generation) return
        await Promise.all(first.states.flatMap(sourcesOf).map(source => clips.resolve(source)))
        if (made !== generation) return
        layer = first
        machine = freshAnimator(first)
        deps.changed?.()
      })
      .catch(error => warn(`animation graph ${path} (${messageOf(error)})`))
  }

  /** Reads the clips the sequence's sections name, once each; a still view draws them landed. */
  const resolveSequenced = () => {
    const clips = bound?.clips
    if (!clips || !sequenced) return
    const names = new Set(sequenced.lanes.flatMap(lane => lane.sections.map(one => one.clip)))
    for (const name of names) {
      const source = sourceOf(name)
      if (clips.clip(clipKeyOf(source))) continue
      void clips.resolve(source).then(clip => clip && deps.changed?.())
    }
  }

  const bind = (): Bound | null => {
    const model = loadedIn(group)
    if (!model) return null
    bound = {
      mixer: deps.engine.animation.createMixer(model),
      clips: createModelClips(deps.engine, model, deps.library, warn),
      actions: new Map(),
    }
    configure()
    resolveSequenced()
    return bound
  }

  /** The clip a slot plays: the clip itself, or a twin of it for a second instance at once. */
  const clipOfSlot = (clip: Clip, slot: string, instance: number): Clip => {
    if (instance === 0) return clip
    let twin = twins.get(slot)
    if (!twin) {
      twin = deps.engine.animation.clip(clip.name, clip.duration, clip.tracks)
      twins.set(slot, twin)
    }
    return twin
  }

  /** The file's notifies a slot passed going to `time`; a jump (a seek, a scrub) passes none. */
  const hear = (slot: string, key: string, time: number, dt: number) => {
    const before = lastTimes.get(slot)
    lastTimes.set(slot, time)
    const list = fileNotifies.get(key)
    const length = bound?.clips.lengths[key] ?? 0
    if (dt <= 0 || !list?.length || length <= 0) return
    for (const notify of list)
      if (passedNotify(before, time, notify.time, length, dt))
        announce(notify.name, { actor: actor.name, clip: labels.get(key) ?? key })
  }

  /** How many poses of each clip this frame has shown so far: the next one's instance. */
  const instances = new Map<string, number>()
  const nextInstance = (key: string): number => {
    const instance = instances.get(key) ?? 0
    instances.set(key, instance + 1)
    return instance
  }
  const slotName = (key: string, instance: number) => (instance === 0 ? key : `${key}#${instance}`)
  /** Kept from frame to frame, as `instances` is: `show` runs per model per frame. */
  const live = new Set<string>()

  const show = (poses: readonly ClipPose[], dt = 0) => {
    if (!bound) return
    instances.clear()
    live.clear()
    for (const pose of poses) live.add(slotName(pose.key, nextInstance(pose.key)))
    for (const [slot, action] of bound.actions)
      if (!live.has(slot) && action.playingNow) action.stop()
    for (const slot of lastTimes.keys()) if (!live.has(slot)) lastTimes.delete(slot)
    instances.clear()
    for (const pose of poses) {
      const instance = nextInstance(pose.key)
      const slot = slotName(pose.key, instance)
      hear(slot, pose.key, pose.time, dt)
      const clip = bound.clips.clip(pose.key)
      if (!clip) continue
      let action = bound.actions.get(slot)
      if (!action) {
        action = bound.mixer.clipAction(clipOfSlot(clip, slot, instance))
        bound.actions.set(slot, action)
      }
      // This keeps the clock (rates, fades): the mixer only poses at its time.
      action.loop = 'repeat'
      action.timeScale = 0
      action.weight = pose.weight
      if (!action.playingNow) action.play()
      action.time = pose.time
    }
    // Every caller hands a list built for this frame alone: no copy.
    shown = poses
  }

  const tell = (happened: readonly ClipHappening[]) => {
    for (const one of happened) {
      const clip = labels.get(one.clip) ?? one.clip
      if (one.kind === 'finished') {
        deps.emit('AnimationFinished', { actor: actor.name, clip })
        continue
      }
      announce(one.name, { actor: actor.name, clip })
    }
  }

  const graphOn = () => animationModeOf(actor) === 'graph' && !override

  const control: AnimControl = {
    get state() {
      if (graphOn()) return machine?.state ?? ''
      const now = player.now
      return now ? (labels.get(now.key) ?? now.key) : ''
    },
    get time() {
      if (graphOn()) return machine?.time ?? 0
      const now = player.now
      const length = now ? bound?.clips.lengths[now.key] : undefined
      return now && length ? clipTime(now, length) : 0
    },
    get playing() {
      return graphOn() ? layer !== null && !graphPaused : player.now !== null && !player.paused
    },
    get clips() {
      return bound?.clips.own ?? []
    },
    get speed() {
      return speed
    },
    set speed(value: number) {
      speed = Number.isFinite(value) ? Math.max(0, value) : 1
    },
    play(name, options = {}) {
      if (animationModeOf(actor) === 'graph' && layer?.states.some(state => state.id === name)) {
        override = false
        asked = { forced: name }
        return
      }
      const clips = bound?.clips
      if (!clips) return warn(`anim.play('${name}'): the model is still loading`)
      const source = sourceOf(name)
      void clips.resolve(source).then(clip => {
        if (!clip) return
        player = playClip(player, clipKeyOf(source), options)
        override = animationModeOf(actor) === 'graph'
      })
    },
    crossfade(name, seconds, options = {}) {
      control.play(name, { ...options, fade: seconds })
    },
    stop(fade = 0) {
      if (animationModeOf(actor) === 'graph') {
        override = false
        asked = { letGo: true }
        player = IDLE_PLAYER
        return
      }
      player = stopClip(player, fade)
    },
    pause() {
      graphPaused = true
      player = { ...player, paused: true }
    },
    resume() {
      graphPaused = false
      player = { ...player, paused: false }
    },
    seek(seconds) {
      const time = Math.max(0, Number(seconds) || 0)
      if (graphOn() && machine) machine = { ...machine, time }
      else if (player.now) player = { ...player, now: { ...player.now, time, fresh: true } }
    },
    set(param, value) {
      custom[param] = value
    },
  }

  return {
    control,
    /** The actor's settings changed in the document: what it plays is set up again. */
    update(next: ActorOf<'model'>) {
      actor = next
      const nextKey = settingsKey(next)
      if (nextKey === key) return
      key = nextKey
      configure()
    },
    /** Reads the graph and the clips again: a file the animator holds was written. */
    reload: () => configure(),
    /**
     * A Level Sequence's track at its head, laid over the actor's own animation by its weight
     * (`sequenceAnimation.ts`); null gives the actor back its own (its state restored).
     */
    sequence(next: SequencedAnimation | null) {
      // Asked every preview frame, the same lanes at another time: their clips are asked once.
      const sameLanes = next?.lanes === sequenced?.lanes
      sequenced = next
      if (!sameLanes) resolveSequenced()
    },
    /** Lets the mixer rest on the pose shown, so a still view stops drawing frames. */
    rest() {
      bound?.mixer.stopAll()
      shown = []
    },
    /** One frame: `reading` is what the body under the model is doing, null for none. */
    step(dt: number, reading: WalkerReading | null) {
      if (!bound && !bind()) return
      const lengths = bound?.clips.lengths ?? {}
      const scaled = dt * speed
      if (graphOn() && layer && machine) {
        const parameters: ParameterReading = { ...walkerParameters(reading, scaled), ...custom }
        const step = advanceAnimator(
          layer,
          machine,
          parameters,
          lengths,
          graphPaused ? 0 : scaled,
          asked,
        )
        asked = {}
        machine = step.next
        for (const one of step.happened)
          if (one.kind === 'finished')
            deps.emit('AnimationFinished', { actor: actor.name, state: one.state })
          else announce(one.name, { actor: actor.name, state: one.state })
        show(
          overlaid(posedClipsOf(layer, machine, lengths, parameters), lengths),
          graphPaused ? 0 : scaled,
        )
        return
      }
      const step = advancePlayer(player, scaled, lengths, notifies)
      player = step.next
      tell(step.happened)
      show(overlaid(posesOf(player, lengths), lengths), player.paused ? 0 : scaled)
    },
    /** The clips showing now: what the editor's view and a test read. */
    shown: () => shown,
    /** The model's clips, once it has loaded. */
    clips: () => bound?.clips ?? null,
    dispose() {
      generation++
      bound?.mixer.stopAll()
    },
  }

  /** The actor's own poses with the sequence's track over them, each at its share. */
  function overlaid(own: readonly ClipPose[], lengths: ClipLengths) {
    if (!sequenced) return own
    const { poses, weight } = sequencedPosesAt(sequenced.lanes, keyOfClip, lengths, sequenced.time)
    if (weight <= 0) return own
    const mixed: ClipPose[] = []
    const lay = (from: readonly ClipPose[], share: number) => {
      for (const pose of from)
        if (pose.weight * share > 0) mixed.push({ ...pose, weight: pose.weight * share })
    }
    lay(own, 1 - weight)
    lay(poses, weight)
    return mixed
  }

  /** The graph's built-in parameters, as ADS's animator system reads them off the walker. */
  function walkerParameters(walker: WalkerReading | null, dt: number): ParameterReading {
    if (!walker) return {}
    // The single step the ground is left with a rise still in the body: a walk off a ledge falls.
    const jumped = walked.grounded && !walker.grounded && walker.verticalSpeed > 0
    const turn = Math.atan2(
      Math.sin(walker.facing - walked.facing),
      Math.cos(walker.facing - walked.facing),
    )
    walked.airborne = walker.grounded ? 0 : walked.airborne + dt
    walked.grounded = walker.grounded
    walked.facing = walker.facing
    return {
      speed: walker.speed,
      forward: walker.forward,
      strafe: walker.strafe,
      grounded: walker.grounded,
      airborne: walked.airborne,
      verticalSpeed: walker.verticalSpeed,
      jumped,
      turning: dt > 0 ? turn / dt : 0,
    }
  }
}
