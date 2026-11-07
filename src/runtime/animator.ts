import type { Object3D } from 'trillion3d'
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
import type { SequencedAnimation } from './sequenceAnimation'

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
    /** A Level Sequence's Skeletal Animation track laid on a model; null gives its own back. */
    sequence(id: string, input: SequencedAnimation | null) {
      animators.get(id)?.animator.sequence(input)
    },
    /** What `self.anim` drives on a model actor; null for any other actor. */
    control(id: string): AnimControl | null {
      return animators.get(id)?.animator.control ?? null
    },
    dispose() {
      for (const { animator } of animators.values()) animator.dispose()
    },
  }
}
