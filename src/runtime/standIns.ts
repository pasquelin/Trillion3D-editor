import type { LoadedModel, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Actor } from '@/model/level'
import { runEach } from '@shared/collections'
import { nothing, ownOf } from './actors'
import { freeAfterFrame } from './afterFrame'
import { buildActor, loadModel, type AssetSource, type BuildOptions } from './build'
import { leaveForGood } from './objectGone'

/** An actor no scene file holds, standing in a world until it is taken away. */
type StandIn = {
  readonly object: Object3D
  /** Takes it away whole; once. */
  remove(): void
}

/** Where stand-ins are built, and what for. */
type StandInPlace = {
  engine: Engine
  scene: { load(url: string): Promise<LoadedModel> }
  parent: Object3D
  assets: AssetSource
  options: BuildOptions
}

/**
 * `actor` — what a sequence spawns — built under the place's parent, its model streamed while it
 * stands. Taken away, it leaves the scene and goes whole: at once its model (one landing later too)
 * and the material file it wears; after the world's next frame, which may still draw or name them,
 * what that file built, its own material and its node.
 */
export function standIn(place: StandInPlace, actor: Actor): StandIn {
  const { engine, scene, parent, assets, options } = place
  const object = buildActor(engine, actor, assets, options)
  // Read before a material file it wears is put on in its place.
  const own = ownOf(object)
  parent.add(object)
  let standing = true
  void loadModel(scene, object, assets, () => standing)
  return {
    object,
    remove() {
      if (!standing) return
      standing = false
      // Out of the scene first, though what it holds refuses to go.
      object.removeFromParent()
      try {
        leaveForGood(object, options.world, [own])
      } finally {
        // A view's camera may have hidden its marker in the last frame: the engine walks a node
        // that stood apart again on the next one, and a destroyed one stops it drawing
        // (`ecarts-moteur.md`). No second's deadline: a hidden page draws none, and the node
        // holds no GPU memory.
        freeAfterFrame([{ dispose: () => object.destroy() }], options.world, { deadline: false })
      }
    },
  }
}

/**
 * A view's stand-ins (a sequence previewed), by actor: every one still standing goes as the view
 * closes (`close`), and none is built after. The view draws on demand: each one that comes or goes
 * asks its world for a frame — none once the view closed, which took every one away with it before
 * its world was disposed.
 */
export function createStandIns(place: StandInPlace) {
  const standing = new Set<StandIn>()
  const byActor = new Map<string, Object3D>()
  const { world } = place.options
  /** The view closed: its world is gone, nothing is built in it any more. */
  let closed = false
  return {
    objectOf: (id: string): Object3D | null => byActor.get(id) ?? null,
    /**
     * `actor` built in the view; what takes it out of the view at once, its node kept for a
     * sequence that still binds it (`detach`), and what takes it away whole (`remove`). Nothing
     * once the view closed: a sequence made again a frame later builds nothing in a world gone.
     */
    add(actor: Actor): { detach(): void; remove(): void } {
      if (closed) return { detach: nothing, remove: nothing }
      const made = standIn(place, actor)
      standing.add(made)
      byActor.set(actor.id, made.object)
      world.invalidate()
      /** Given out no more: what objectOf says of its actor is another's, or none. */
      const forget = () => {
        if (byActor.get(actor.id) === made.object) byActor.delete(actor.id)
      }
      return {
        detach() {
          // Taken away already, or with its view.
          if (!standing.has(made)) return
          forget()
          made.object.removeFromParent()
          world.invalidate()
        },
        remove() {
          // Taken away with its view already: its world may be gone.
          if (!standing.delete(made)) return
          // Forgotten first: one that refuses to go is given out no more, its node destroyed.
          forget()
          try {
            made.remove()
          } finally {
            world.invalidate()
          }
        },
      }
    },
    /** The view closes: every stand-in still standing taken away, though one throws as it goes —
     *  the first failure is thrown once all went —, and none built after. */
    close() {
      closed = true
      const all = [...standing]
      standing.clear()
      byActor.clear()
      runEach(all, made => made.remove())
    },
  }
}
