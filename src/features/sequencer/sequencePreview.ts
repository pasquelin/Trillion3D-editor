import type { Object3D } from 'trillion3d'
import type { Viewport } from '@/engine/viewport'
import { actorsById } from '@/model/hierarchy'
import type { Actor, Level } from '@/model/level'
import { pageMixer } from '@/runtime/audio/pageMixer'
import { pageContext, soundLoader } from '@/runtime/audio/pageContext'
import { createSequenceSounds } from '@/runtime/sequenceAudio'
import { composedFrameAt, type ComposedSequence } from '@/runtime/sequenceCompose'
import { editorAssets } from '@/vfs/projectUrls'
import {
  animateFrame,
  applyFrame,
  createCutEye,
  restoreActor,
  type BoundActor,
} from '@/runtime/sequencePlayer'
import { sequenceViewportModel } from '@/features/animation/viewportAnimation'
import { writeLog } from '@/stores/editor'
import { sameOrder } from '@shared/collections'
import type { Us } from '@shared/domain/time'

/**
 * A Level Sequence previewed in the level's viewport, as a sequencer drives the editor's
 * world: the frame under the head written on the actors' engine objects — never on the scene
 * document — and, while the cuts are locked, the view seen through the camera on air. The actors
 * it carries (spawnables) stand in the view while it previews. Ended, it puts every object back
 * as the scene file has it, takes its spawnables away and gives the editor its own eye again.
 */
export type PreviewFrame = {
  /** The sequence with its sub-sequences (`sequenceCompose.ts`). */
  composed: ComposedSequence
  time: Us
  level: Level
  lockCuts: boolean
  /** Whether the head runs: the sounds play then, never under a scrub. */
  playing: boolean
}

export function createSequencePreview(viewport: Viewport) {
  const { engine, world } = viewport
  const sounds = createSequenceSounds(
    pageContext,
    soundLoader(editorAssets),
    text => writeLog('warning', 'engine', text),
    // Through the project's sound classes, as the game plays them.
    group => pageMixer()?.input(group) ?? null,
  )
  const eye = createCutEye(engine, world)
  /** What was written, so it can be put back — and rewritten when the scene rebuilt an object. */
  let written = new Map<string, Object3D>()
  let wanted: PreviewFrame | null = null
  let dirty = false
  /** The spawnables standing in the view, each with the template it was built from. */
  const spawned = new Map<string, { actor: Actor; remove: () => void }>()
  /** The models whose animation the preview holds: given back when it ends. */
  let animated = new Set<string>()
  /** The view's markers, walked once per scene and spawnables rather than on each frame. */
  let markers: { level: Level; spawns: readonly Actor[]; held: Object3D[] } | null = null

  /**
   * Who an actor id is for one frame, each answered once: the frame, its animation and its cut
   * each ask for every binding.
   */
  const boundIn = (level: Level, spawns: readonly Actor[]) => {
    const held = new Map<string, BoundActor | null>()
    return (actorId: string): BoundActor | null => {
      const known = held.get(actorId)
      if (known !== undefined) return known
      const actor = actorsById(level).get(actorId) ?? spawns.find(one => one.id === actorId)
      const object = actor ? viewport.objectOf(actor.id) : null
      const bound: BoundActor | null =
        actor && object
          ? { actor, object, animate: input => sequenceViewportModel(viewport, actorId, input) }
          : null
      held.set(actorId, bound)
      return bound
    }
  }

  const markersOf = (level: Level, spawns: readonly Actor[]): Object3D[] => {
    if (markers?.level !== level || markers.spawns !== spawns)
      markers = { level, spawns, held: viewport.markers() }
    return markers.held
  }

  /** The view holds the spawnables `spawns` says, each built again when its template changed. */
  const respawn = (spawns: readonly Actor[]) => {
    for (const [id, made] of spawned)
      if (!spawns.includes(made.actor)) {
        made.remove()
        spawned.delete(id)
      }
    for (const actor of spawns)
      if (!spawned.has(actor.id))
        spawned.set(actor.id, { actor, remove: viewport.spawnPreview(actor) })
  }

  const giveBack = () => {
    eye.giveBack()
    viewport.setGameView(false)
  }

  const putBack = (level: Level | null, keep: ReadonlySet<string>) => {
    const byId = level ? actorsById(level) : null
    for (const [actorId, object] of written) {
      if (keep.has(actorId)) continue
      const actor = byId?.get(actorId)
      // An object the scene has rebuilt since is the file's already.
      if (actor && viewport.objectOf(actorId) === object) restoreActor({ actor, object })
      written.delete(actorId)
    }
  }

  /** Whether the scene rebuilt an object the preview had written on: it shows the file again. */
  const rebuilt = () => {
    // Asked before every drawn frame while a sequence tab is open: no copy of the map.
    for (const [id, object] of written) if (viewport.objectOf(id) !== object) return true
    return false
  }

  const write = (frame: PreviewFrame) => {
    const { composed } = frame
    respawn(composed.spawns)
    const bound = boundIn(frame.level, composed.spawns)
    const keep = composed.actorIds
    putBack(frame.level, keep)
    const read = composedFrameAt(composed, frame.time)
    applyFrame(read, bound)
    animated = animateFrame(read, bound, animated)
    sounds.sync(composed.audio, frame.time, frame.playing)
    written = new Map()
    for (const id of keep) {
      const object = viewport.objectOf(id)
      if (object) written.set(id, object)
    }
    const lens = frame.lockCuts ? eye.show(read, bound) : null
    if (!lens) return giveBack()
    // Seen through a cut, the view is the game's: no marker, its own camera's least of all.
    const hidden = markersOf(frame.level, composed.spawns)
    if (!sameOrder(hidden, lens.hidden)) lens.hidden = hidden
    viewport.setGameView(true)
  }

  // Before each drawn frame: after the scene has synced its objects, before they are drawn. One
  // preview per viewport, for that viewport's life: the hook goes with its world.
  world.beforeFrame(() => {
    if (!wanted || (!dirty && !rebuilt())) return
    // Written again because the scene rebuilt an object, which may carry a marker of its own.
    if (!dirty) markers = null
    dirty = false
    write(wanted)
  })

  return {
    show(frame: PreviewFrame) {
      wanted = frame
      dirty = true
      world.invalidate()
    },
    /** The objects as the scene file has them, and the editor's own eye. */
    end(level: Level | null) {
      wanted = null
      sounds.stop()
      for (const id of animated) sequenceViewportModel(viewport, id, null)
      animated = new Set()
      putBack(level, new Set())
      respawn([])
      giveBack()
      world.invalidate()
    },
  }
}

export type SequencePreview = ReturnType<typeof createSequencePreview>
