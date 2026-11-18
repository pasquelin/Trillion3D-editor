import type { Object3D, World } from 'trillion3d'
import type { Viewport } from '@/engine/viewport'
import { projectModules } from '@/engine/openProjectModules'
import { animationPlayed } from '@/model/animationModule'
import type { ActorOf, Level } from '@/model/level'
import { sceneBuilt } from '@/model/sceneBuilt'
import { readAnimationGraph } from '@/runtime/animator'
import {
  createModelAnimator,
  loadedIn,
  type ModelAnimator,
  type ModelAnimatorDeps,
} from '@/runtime/animation/modelAnimator'
import { createMotionLibrary } from '@/runtime/animation/modelClips'
import type { ModelSource } from '@/runtime/sequenceSpec'
import { onAvatarPreview, previewedLevel } from '@/features/avatar/avatarPreview'
import { useEditorStore, writeLog } from '@/stores/editor'
import { levelDocumentState, useLevelStore } from '@/stores/level'
import { openGameMode, useProjectStore } from '@/stores/project'
import { editorAssets } from '@/vfs/projectUrls'
import { animationGraphDocuments } from './animationGraphDocuments'
import { motionFilesChanged } from './motionFiles'
import { publishClips } from './viewportClips'

/**
 * The level's models animated in the editor's viewport, as a realtime viewport ticks its
 * Skeletal Mesh actors: each plays what its Details › Animation says — one clip, or its graph
 * standing still (no body walks it while editing) — the graph as its tab holds it, unsaved edits
 * included. « Temps réel » off, each holds its pose. While a game runs they stop: the game plays
 * its own. The level is the view's own document's, edited or parked behind another's tab while a
 * sequence's view of its world is seen.
 */
/**
 * Each world's way in for the Sequence editor's preview: what a model's animation track plays on. By
 * world, not by view: a sequence's tab draws the scene's world, whose models the scene's own view
 * animates.
 */
const sequenceEditors = new WeakMap<World, (actorId: string) => ModelSource | null>()

/**
 * What a Level Sequence's Skeletal Animation track plays on, for a model of the view's world —
 * the engine's sequence lays its clips over what the model plays itself; null for an actor that
 * is no model of it.
 */
export function sequenceViewportModel(viewport: Viewport, actorId: string): ModelSource | null {
  return sequenceEditors.get(viewport.world)?.(actorId) ?? null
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
  sequenceEditors.set(
    viewport.world,
    actorId => animators.get(actorId)?.animator.sequenceModel ?? null,
  )
  /** Frames to draw on a still view: the pose a change asked for, then rest. */
  let settling = 0

  const clear = () => {
    for (const { animator } of animators.values()) animator.dispose()
    animators.clear()
  }

  /** The view's own level as it draws it (`sceneBuilt`, the scene the view's objects are built
   *  from): the avatar standing at a start is animated as the scene's own models. */
  const shownLevel = (): Level | null => {
    const level = levelDocumentState(viewport.document)?.level
    return level ? sceneBuilt(previewedLevel(level, openGameMode()), projectModules()) : null
  }
  let shown: { level: Level | null; playing: boolean } | null = null
  const sync = () => {
    const level = shownLevel()
    const playing = useEditorStore.getState().play === 'playing'
    if (shown?.level === level && shown.playing === playing) return
    shown = { level, playing }
    // The project switching the animation off: no model asks the engine for a mixer, each at rest.
    if (!level || playing || !animationPlayed(projectModules())) return clear()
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
  // A model built anew in its actor's place — its manifest compiled again, the built world drawing
  // it now — is a new node, the level unchanged: its animator, and a sequence's track through it,
  // would go on posing the old node's model, destroyed with it, and the new one stand still.
  const offLanded = viewport.onLanded(() => {
    for (const [id, { object }] of animators)
      if (viewport.objectOf(id) !== object) {
        shown = null
        return later()
      }
  })
  const offLevel = useLevelStore.subscribe(later)
  const offAvatar = onAvatarPreview(later)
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
    sequenceEditors.delete(viewport.world)
    offLanded()
    offLevel()
    offAvatar()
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
