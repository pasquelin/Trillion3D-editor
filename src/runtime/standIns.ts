import type { LoadedModel, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Actor } from '@/model/level'
import { runEach } from '@shared/collections'
import { nothing, ownOf } from './actors'
import { buildActor, hungActors, loadModel, type AssetSource, type BuildOptions } from './build'
import { holderOf } from './mounts'
import { destroyForGood } from './objectGone'
import type { Presence } from './sequenceSpec'

/** An actor no scene file holds, standing in a world until it is taken away. */
type StandIn = {
  readonly object: Object3D
  /**
   * In the world or out of it, its node kept off its parent meanwhile — not drawn, nor its light
   * nor its sound, a ragdoll of it out of the physics: what a sequence's Spawned track writes.
   */
  readonly presence: Presence
  /** Takes it away whole; once. */
  remove(): void
}

/** Where stand-ins are built, and what for. */
type StandInPlace = {
  engine: Engine
  scene: { load(url: string): Promise<LoadedModel> }
  /** The node it hangs on: the root of what a sequence spawns, or another stand-in's mount. */
  parent: Object3D
  assets: AssetSource
  options: BuildOptions
  /** Its model landed — and for a view's stand-ins (`createStandIns`), one built, once a task —:
   *  what dresses the view's objects (its display mode) dresses it too. */
  landed?: () => void
}

/**
 * `actor` — what a sequence spawns — built under the place's parent, its model streamed while it
 * stands. Taken away, it goes whole and at once: its model (one landing later too), the material
 * file it wears, its node; what that file built and its own material after the world's next frame,
 * which may still draw them. Another stand-in hung on it is taken off first, left whole to go on
 * its own, as the scene's own children are (`levelSync.ts`).
 */
export function standIn(place: StandInPlace, actor: Actor): StandIn {
  const { engine, scene, parent, assets, options } = place
  const object = buildActor(engine, actor, assets, options)
  // Read before a material file it wears is put on in its place.
  const own = ownOf(object)
  parent.add(object)
  let standing = true
  let present = true
  void loadModel(scene, object, assets, () => standing).then(() => {
    if (standing && actor.kind === 'model') place.landed?.()
  })
  return {
    object,
    presence: {
      get spawned() {
        return present
      },
      set spawned(on: boolean) {
        if (!standing || on === present) return
        present = on
        if (on) parent.add(object)
        else object.removeFromParent()
      },
    },
    remove() {
      if (!standing) return
      standing = false
      for (const child of hungActors(object)) child.removeFromParent()
      destroyForGood(object, options.world, own)
    },
  }
}

/**
 * A view's stand-ins (a sequence previewed), by actor: every one still standing goes as the view
 * closes (`close`), and none is built after. The view draws on demand: each one that comes or goes
 * asks its world for a frame — none once the view closed, which took every one away with it before
 * its world was disposed.
 */
export function createStandIns(given: StandInPlace) {
  const standing = new Set<StandIn>()
  const byActor = new Map<string, Object3D>()
  /** The nodes of those in the view, in its world or out of it: none taken out for good. */
  const inView = new Set<Object3D>()
  const { world } = given.options
  /** The view closed: its world is gone, nothing is built in it any more. */
  let closed = false
  /** Landings told once a task: a sequence brings its stand-ins in together. */
  let telling = false
  const tell = () => {
    if (!given.landed || telling) return
    telling = true
    queueMicrotask(() => {
      telling = false
      if (!closed) given.landed?.()
    })
  }
  const place: StandInPlace = { ...given, landed: tell }
  return {
    objectOf: (id: string): Object3D | null => byActor.get(id) ?? null,
    /**
     * Every stand-in in the view, in its world or out of it as its Spawned track says, oldest
     * first — one hung on another after it —: what the view's display mode dresses, so that one
     * coming back wears the mode drawn then. None taken out of the view for good or away.
     */
    standing: (): Iterable<Object3D> => inView,
    /**
     * `actor` built in the view, hung on the stand-in of the actor it hangs under (`parentId`) —
     * on its mount, a camera rig's —, standing already, else at the view's root; what takes it out
     * of the view at once, its node kept for a sequence that still binds it (`detach`), what puts
     * it in the view or out of it as the sequence previewed says, given out all the while
     * (`presence`) — out with the one it hangs on —, and what takes it away whole (`remove`).
     * Nothing once the view closed: a sequence made again a frame later builds nothing in a world
     * gone.
     */
    add(actor: Actor): { detach(): void; remove(): void; presence: Presence } {
      if (closed) return { detach: nothing, remove: nothing, presence: { spawned: false } }
      const above = actor.parentId ? byActor.get(actor.parentId) : undefined
      const made = standIn(above ? { ...place, parent: holderOf(above) } : place, actor)
      standing.add(made)
      byActor.set(actor.id, made.object)
      inView.add(made.object)
      tell()
      world.invalidate()
      /** In the view still: not taken out for good (`detach`) — what a sequence still binding it
       *  writes is let be then —, nor away, nor with its view. */
      const shown = () => inView.has(made.object)
      /** Given out no more: what objectOf says of its actor is another's, or none. */
      const forget = () => {
        if (byActor.get(actor.id) === made.object) byActor.delete(actor.id)
      }
      return {
        detach() {
          if (!shown()) return
          forget()
          inView.delete(made.object)
          made.object.removeFromParent()
          world.invalidate()
        },
        presence: {
          get spawned() {
            return made.presence.spawned
          },
          set spawned(on: boolean) {
            if (!shown() || on === made.presence.spawned) return
            made.presence.spawned = on
            world.invalidate()
          },
        },
        remove() {
          // Taken away with its view already: its world may be gone.
          if (!standing.delete(made)) return
          // Forgotten first: one that refuses to go is given out no more, its node destroyed.
          forget()
          inView.delete(made.object)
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
      inView.clear()
      runEach(all, made => made.remove())
    },
  }
}
