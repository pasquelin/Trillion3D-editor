import type { Object3D } from 'trillion3d'
import type { Viewport } from '@/engine/viewport'
import type { ActorOf, Level } from '@/model/level'
import { readAnimationGraph } from '@/runtime/animator'
import {
  createModelAnimator,
  loadedIn,
  type ModelAnimator,
  type ModelAnimatorDeps,
} from '@/runtime/animation/modelAnimator'
import { createMotionLibrary } from '@/runtime/animation/modelClips'
import type { SequencedAnimation } from '@/runtime/sequenceAnimation'
import { onPawnPreview, shownLevel } from '@/features/pawn/pawnPreview'
import { useEditorStore, writeLog } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { editorAssets } from '@/vfs/projectUrls'
import { animationGraphDocuments } from './animationGraphDocuments'
import { motionFilesChanged } from './motionFiles'
import { publishClips } from './viewportClips'

/**
 * The level's models animated in the editor's viewport, as a realtime viewport ticks its
 * Skeletal Mesh actors: each plays what its Details › Animation says — one clip, or its graph
 * standing still (no body walks it while editing) — the graph as its tab holds it, unsaved edits
 * included. « Temps réel » off, each holds its pose. While a game runs they stop: the game plays
 * its own.
 */
/** Each viewport's way in for the Sequencer's preview: a model's Skeletal Animation track. */
const sequencers = new WeakMap<
  Viewport,
  (actorId: string, input: SequencedAnimation | null) => void
>()

/**
 * Lays a Level Sequence's Skeletal Animation track over a model of the level's view, at the
 * preview's head — the Sequencer scrubbing a skinned model in the editor world; null gives
 * the model back what its Details › Animation say.
 */
export function sequenceViewportModel(
  viewport: Viewport,
  actorId: string,
  input: SequencedAnimation | null,
): void {
  sequencers.get(viewport)?.(actorId, input)
}

export function attachViewportAnimation(viewport: Viewport): () => void {
  const deps: ModelAnimatorDeps = {
    engine: viewport.engine,
    library: createMotionLibrary(editorAssets),
    // Read again at each reload, as Play reads it: a graph's tab is edited while it plays here.
    readGraph: (path: string) => readAnimationGraph(editorAssets, path),
    warn: (text: string) => writeLog('warning', 'engine', text),
    emit: () => {},
    changed: () => wake(),
  }
  const animators = new Map<string, { object: Object3D; animator: ModelAnimator }>()
  /** What the Sequencer's preview lays on each model, kept for a model built again. */
  const sequenced = new Map<string, SequencedAnimation>()
  sequencers.set(viewport, (actorId, input) => {
    if (input) sequenced.set(actorId, input)
    else sequenced.delete(actorId)
    animators.get(actorId)?.animator.sequence(input)
    wake()
  })
  /** Frames to draw on a still view: the pose a change asked for, then rest. */
  let settling = 0

  const clear = () => {
    for (const { animator } of animators.values()) animator.dispose()
    animators.clear()
  }

  let shown: { level: Level | null; playing: boolean } | null = null
  const sync = () => {
    // As the view draws it: the pawn standing at a start is animated as the scene's own models.
    const level = shownLevel()
    const playing = useEditorStore.getState().play === 'playing'
    if (shown?.level === level && shown.playing === playing) return
    shown = { level, playing }
    if (!level || playing) return clear()
    const alive = new Set<string>()
    for (const actor of level.actors) {
      if (actor.kind !== 'model') continue
      const object = viewport.objectOf(actor.id)
      if (!object) continue
      alive.add(actor.id)
      const held = animators.get(actor.id)
      // A model rebuilt is a new node: its animator starts over on it.
      if (held && held.object === object) held.animator.update(actor satisfies ActorOf<'model'>)
      else {
        held?.animator.dispose()
        const animator = createModelAnimator(actor, object, deps)
        animator.sequence(sequenced.get(actor.id) ?? null)
        animators.set(actor.id, { object, animator })
      }
    }
    for (const [id, { animator }] of animators)
      if (!alive.has(id)) {
        animator.dispose()
        animators.delete(id)
      }
    wake()
  }

  /** When the level was last read: how long frames are kept coming for a model still loading. */
  let synced = performance.now()

  /** A change to show: a few frames of it, even on a still view. */
  const wake = () => {
    synced = performance.now()
    settling = SETTLE_FRAMES
    viewport.world.invalidate()
  }

  const stopFrames = viewport.world.onFrame(frame => {
    const realtime = useEditorStore.getState().realtime
    let landing = false
    for (const [id, { object, animator }] of animators) {
      const bound = animator.clips()
      // A model still loading is bound on a later frame: keep them coming until it has landed.
      if (!bound) landing ||= loadedIn(object) === null
      if (!realtime && settling <= 0 && bound) continue
      animator.step(realtime ? frame.delta : 0, null)
      const clips = animator.clips()
      if (clips) publishClips(id, clips.ownClips, clips.rigged)
    }
    if (landing && performance.now() - synced < LANDING_MS) viewport.world.invalidate()
    if (realtime) return
    settling -= 1
    if (settling > 0) viewport.world.invalidate()
    else for (const { animator } of animators.values()) animator.rest()
  })

  // After the viewport's own sync, which builds the node a model hangs under.
  const later = () => queueMicrotask(sync)
  later()
  const offLevel = useLevelStore.subscribe(later)
  const offPawn = onPawnPreview(later)
  const offProject = useProjectStore.subscribe(later)
  let realtime = useEditorStore.getState().realtime
  const offEditor = useEditorStore.subscribe(state => {
    if (state.realtime !== realtime) {
      realtime = state.realtime
      wake()
    }
    later()
  })
  const offGraphs = animationGraphDocuments.useEntries.subscribe((state, previous) => {
    for (const [path, entry] of Object.entries(state.entries))
      if (previous.entries[path]?.value !== entry.value) reloadUsing(path)
  })
  // A motion file written anew: every model reads its clips again from a fresh library.
  const offMotions = motionFilesChanged(() => {
    deps.library = createMotionLibrary(editorAssets)
    clear()
    shown = null
    later()
  })
  function reloadUsing(path: string) {
    for (const [id, { animator }] of animators) {
      const actor = shownLevel()?.actors.find(one => one.id === id)
      if (actor?.kind === 'model' && actor.animator?.graph === path) animator.reload()
    }
  }

  return () => {
    sequencers.delete(viewport)
    offLevel()
    offPawn()
    offProject()
    offEditor()
    offGraphs()
    offMotions()
    stopFrames()
    clear()
  }
}

/** Enough frames for a model still loading its clips to land on the pose asked for. */
const SETTLE_FRAMES = 30
/** How long frames are drawn for a model still loading, past which a failed load is let be. */
const LANDING_MS = 20_000
