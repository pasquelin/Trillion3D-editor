import type { LoadedModel, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Actor } from '@/model/level'
import { ownOf } from './actors'
import { buildActor, loadModel, type AssetSource, type BuildOptions } from './build'
import { leaveForGood } from './levelSync'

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
      // Its node goes though what it holds refused to.
      try {
        leaveForGood(object, options.world, [own])
      } finally {
        object.destroy()
      }
    },
  }
}

/** A view's stand-ins (a sequence previewed), by actor: every one still standing goes at its end. */
export function createStandIns(place: StandInPlace) {
  const standing = new Set<StandIn>()
  const byActor = new Map<string, Object3D>()
  return {
    objectOf: (id: string): Object3D | null => byActor.get(id) ?? null,
    /** `actor` built in the view; what takes it away. */
    add(actor: Actor): () => void {
      const made = standIn(place, actor)
      standing.add(made)
      byActor.set(actor.id, made.object)
      return () => {
        made.remove()
        standing.delete(made)
        if (byActor.get(actor.id) === made.object) byActor.delete(actor.id)
      }
    },
    /** Every stand-in still standing taken away: the view goes. Every one, though one throws as it
     *  goes: the first failure is thrown once all went. */
    clear() {
      let failed: { error: unknown } | null = null
      for (const made of standing)
        try {
          made.remove()
        } catch (error) {
          failed ??= { error }
        }
      standing.clear()
      byActor.clear()
      if (failed) throw failed.error
    },
  }
}
