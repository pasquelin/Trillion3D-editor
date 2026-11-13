import type { LoadedModel, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Actor } from '@/model/level'
import { runEach } from '@shared/collections'
import { ownOf } from './actors'
import { buildActor, loadModel, type AssetSource, type BuildOptions } from './build'
import { destroyForGood } from './objectGone'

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
 * stands. Taken away, it goes whole and at once: its model (one landing later too), the material
 * file it wears, its node; what that file built and its own material after the world's next frame,
 * which may still draw them.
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
      destroyForGood(object, options.world, own)
    },
  }
}

/**
 * A view's stand-ins (a sequence previewed), by actor: every one still standing goes at its end. The
 * view draws on demand: each one that comes or goes asks its world for a frame — none once the view
 * closed, which took every one away with it (`clear`) before its world was disposed.
 */
export function createStandIns(place: StandInPlace) {
  const standing = new Set<StandIn>()
  const byActor = new Map<string, Object3D>()
  const { world } = place.options
  return {
    objectOf: (id: string): Object3D | null => byActor.get(id) ?? null,
    /** `actor` built in the view; what takes it away. */
    add(actor: Actor): () => void {
      const made = standIn(place, actor)
      standing.add(made)
      byActor.set(actor.id, made.object)
      world.invalidate()
      return () => {
        // Taken away with its view already: its world may be gone.
        if (!standing.delete(made)) return
        // Forgotten first: one that refuses to go is given out no more, its node destroyed.
        if (byActor.get(actor.id) === made.object) byActor.delete(actor.id)
        try {
          made.remove()
        } finally {
          world.invalidate()
        }
      }
    },
    /** Every stand-in still standing taken away: the view goes. Every one, though one throws as it
     *  goes: the first failure is thrown once all went. */
    clear() {
      const all = [...standing]
      standing.clear()
      byActor.clear()
      runEach(all, made => made.remove())
    },
  }
}
