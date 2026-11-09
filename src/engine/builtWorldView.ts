import type { Object3D, World } from 'trillion3d'
import type { AssetSource } from '@/runtime/build'
import { writeLog } from '@/stores/editor'
import { messageOf } from '@shared/guards'

/**
 * The scene's built world (`level.buildHlod`) drawn in the edit view in place of the model actors
 * it holds: one model, one partition and one HLOD chain over every building — the one chain the
 * engine draws a world with. The actors keep their objects, to be picked and moved, without their
 * own models: drawn twice, the first loaded would hold the chain.
 */

/** What the view draws of a build: its manifest, read at a revision, and the actors it holds. */
export type BuiltWorldShown = { manifest: string; revision: number; actors: readonly string[] }

export type BuiltWorldView = {
  /** Draws `built` in place of its actors, or gives them back their models (null). */
  show(built: BuiltWorldShown | null): void
  /** Whether the actor `id`'s model is the built world's to draw. */
  covers(id: string): boolean
}

export function createBuiltWorldView(
  world: World,
  assets: AssetSource,
  /** Builds again the actors whose model the world takes over or gives back. */
  rebuild: (ids: readonly string[]) => void,
): BuiltWorldView {
  let covered = new Set<string>()
  let key = ''
  let model: Object3D | null = null
  /** Bumped by every world asked: only the last one asked is added. */
  let serial = 0

  const unload = () => {
    model?.removeFromParent()
    model = null
  }

  return {
    covers: id => covered.has(id),
    show(built) {
      const next = new Set(built?.actors ?? [])
      const changed = [...new Set([...covered, ...next])].filter(
        id => covered.has(id) !== next.has(id),
      )
      covered = next
      const nextKey = built ? `${built.manifest}?${built.revision}` : ''
      if (nextKey !== key) {
        key = nextKey
        const mine = ++serial
        unload()
        if (built)
          void assets
            .url(built.manifest)
            .then(url => world.scene.load(url))
            .then(loaded => {
              if (mine !== serial) return
              model = loaded
              world.scene.add(loaded)
              world.invalidate()
            })
            .catch((error: unknown) =>
              writeLog('warning', 'engine', `${built.manifest}: ${messageOf(error)}`),
            )
      }
      // Their own models go once the world is asked, so the world holds the chain.
      if (changed.length) rebuild(changed)
    },
  }
}
