import type { Clip, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { ActorOf } from '@/model/level'
import { animationGraphOf, type AnimationGraph } from '@shared/domain/animationGraph'
import { onceByKey } from '@/helpers/onceByKey'
import type { AssetSource } from './build'
import { createMotionLibrary } from './animation/modelClips'
import {
  createModelAnimator,
  type AnimControl,
  type ModelAnimator,
  type WalkerReading,
} from './animation/modelAnimator'
import type { ScriptLog } from './scripting'
import type { ModelSource } from './sequenceSpec'

/** An `.anim.json` as the game's files say it: held in the editor, unsaved edits included. */
export const readAnimationGraph = async (
  assets: AssetSource,
  path: string,
): Promise<AnimationGraph> => animationGraphOf(await assets.read(path))

/** A game's graphs, each read once: one read for every model naming it, a failed one asked again. */
export function graphReader(assets: AssetSource): (path: string) => Promise<AnimationGraph> {
  const graphs = onceByKey(path => readAnimationGraph(assets, path))
  return path => graphs.get(path)
}

/**
 * The game's animated models: every model actor plays what its Details › Animation says — one
 * clip or its graph (`modelAnimator.ts`) — and answers `self.anim`; their notifies and markers go
 * on the game's bus.
 */
export function createAnimators(deps: {
  engine: Engine
  assets: AssetSource
  log: ScriptLog
  emit(event: string, data: Record<string, unknown>): void
  models: readonly { actor: ActorOf<'model'>; object: Object3D }[]
}) {
  const library = createMotionLibrary(deps.assets)
  const readGraph = graphReader(deps.assets)
  const animators = new Map<string, { object: Object3D; animator: ModelAnimator }>()
  const adopt = (actor: ActorOf<'model'>, object: Object3D) => {
    const animator = createModelAnimator(actor, object, {
      engine: deps.engine,
      library,
      readGraph,
      warn: text => deps.log('warning', text),
      emit: deps.emit,
    })
    animators.set(actor.id, { object, animator })
    return () => {
      animator.dispose()
      if (animators.get(actor.id)?.animator === animator) animators.delete(actor.id)
    }
  }
  for (const { actor, object } of deps.models) adopt(actor, object)

  return {
    /** One frame: `readingOf` says what the body under an object is doing, null for none. */
    step(dt: number, readingOf: (object: Object3D) => WalkerReading | null) {
      for (const { object, animator } of animators.values()) animator.step(dt, readingOf(object))
    },
    /** A model the game builds later (a sequence's spawnable); the answer takes it away. */
    adopt,
    /** What a Level Sequence's Skeletal Animation track plays on a model; null for another actor. */
    sequenceModel(id: string): ModelSource | null {
      return animators.get(id)?.animator.sequenceModel ?? null
    },
    /** What `self.anim` drives on a model actor; null for any other actor. */
    control(id: string): AnimControl | null {
      return animators.get(id)?.animator.control ?? null
    },
    /**
     * The engine's clip `clip` names for the model actor `id` — its own, a motion file retargeted
     * onto it, as Details › Animation names one (a ragdoll's get-up) —, once its model has loaded;
     * null for another actor, or a clip it cannot have (said by its animator). Never refused.
     */
    clipOf(id: string, clip: string): Promise<Clip | null> {
      const model = animators.get(id)?.animator.sequenceModel
      if (!model) return Promise.resolve(null)
      return new Promise(resolve => {
        const tracks = model.tracks()
        if (tracks) return resolve(tracks.clip(clip))
        // Made once the model has loaded; none if its animator goes first.
        const off = model.onBound(() => {
          off()
          resolve(model.tracks()?.clip(clip) ?? null)
        })
      })
    },
    dispose() {
      for (const { animator } of animators.values()) animator.dispose()
    },
  }
}

type Animators = ReturnType<typeof createAnimators>

/**
 * `self.anim` on a model that plays nothing: at rest, no clip, no time, never playing, its speed
 * kept as a script sets it and changing nothing; every call does nothing, but a clip asked not to
 * loop is told to `ends`, which ends it as it would have ended.
 */
function stillControl(ends: (clip: string) => void): AnimControl {
  const played = (clip: string, options?: { loop?: boolean }) => {
    if (options?.loop === false) ends(clip)
  }
  return {
    state: '',
    time: 0,
    playing: false,
    clips: [],
    speed: 1,
    play: played,
    crossfade: (clip, _seconds, options) => played(clip, options),
    stop: () => {},
    pause: () => {},
    resume: () => {},
    seek: () => {},
    set: () => {},
  }
}

/**
 * The game's models while the project switches the animation off (`animationPlayed`), shaped as
 * `createAnimators`: none asks the engine for a mixer, none reads a clip or a graph, and
 * `self.anim` on each answers a still control of its own (`stillControl`). Nothing a script waits
 * for waits for ever: a clip asked not to loop ends at the next step with `AnimationFinished`, as
 * it would have.
 */
export function stillAnimators(deps: {
  emit(event: string, data: Record<string, unknown>): void
  models: readonly { actor: ActorOf<'model'> }[]
}): Animators {
  /** The clips asked since the last step that end at the next, by model. */
  const ending: { actor: string; clip: string }[] = []
  const controls = new Map<string, AnimControl>()
  for (const { actor } of deps.models)
    controls.set(
      actor.id,
      stillControl(clip => ending.push({ actor: actor.name, clip })),
    )
  return {
    // Those a listener asks end at the step after.
    step: () => {
      for (const ended of ending.splice(0)) deps.emit('AnimationFinished', ended)
    },
    adopt: () => () => {},
    sequenceModel: () => null,
    control: id => controls.get(id) ?? null,
    // No mixer: a ragdoll gets up by its own muscles, as the engine plays a get-up clip only
    // while its animation runs.
    clipOf: () => Promise.resolve(null),
    dispose: () => void ending.splice(0),
  }
}
