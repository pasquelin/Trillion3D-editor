import type { LoadedModel, Object3D, World } from 'trillion3d'
import type { AssetSource } from '@/runtime/build'
import { modelLoaded } from '@/runtime/modelLoadHook'
import { writeLog } from '@/stores/editor'
import { changedMembers } from '@shared/collections'
import { messageOf } from '@shared/guards'

/**
 * The scene's built world (`level.buildHlod`) drawn in the edit view in place of the model and mesh
 * actors it holds: one model, one partition and one HLOD chain over every building — the one chain
 * the engine draws a world with. The actors keep their objects, to be picked and moved: a model
 * loads none of its own, a mesh draws nothing itself (`onlyOwnerSee`, its children stay drawn);
 * drawn twice, the first loaded would hold the chain.
 */

/** What the view draws of a build: its manifest, read at a revision, and the actors it holds. */
export type BuiltWorldShown = { manifest: string; revision: number; actors: readonly string[] }

export type BuiltWorldView = {
  /** Draws `built` in place of its actors, or gives them back their models (null). */
  show(built: BuiltWorldShown | null): void
  /** Whether the actor `id`'s model is the built world's to draw: asked for, loaded or not. */
  covers(id: string): boolean
  /** Whether the actor `id`'s own mesh is hidden: the world has loaded and draws it. */
  hides(id: string): boolean
}

export function createBuiltWorldView(
  world: World,
  assets: AssetSource,
  /** Builds again the model actors whose model the world takes over or gives back. */
  rebuild: (ids: readonly string[]) => void,
  /** Covers or uncovers the mesh actors the world draws, or no longer does. */
  cover: (ids: readonly string[]) => void,
): BuiltWorldView {
  /** The actors the world is asked to draw: their models are not loaded of their own. */
  let covered = new Set<string>()
  let key = ''
  /** The manifest that failed to load: not asked again until the build changes. */
  let failedKey = ''
  /** The world drawn, once loaded: only then is a mesh hidden, never for nothing. */
  let model: Object3D | null = null
  /** Bumped by every world asked: only the last one asked is added. */
  let serial = 0

  /** Frees the world drawn (off its scene, its cells and images let go): none is left behind. */
  const unload = () => {
    model?.destroy()
    model = null
  }

  /** The world `built` loaded and added, unless another was asked since; none stays on a failure. */
  const draw = async (built: BuiltWorldShown, mine: number) => {
    let drawn: LoadedModel
    try {
      drawn = await world.scene.load(await assets.url(built.manifest))
    } catch (error) {
      return failed(built, mine, error)
    }
    // Asked again since: this one was loaded for nothing, and is freed.
    if (mine !== serial) {
      drawn.destroy()
      return
    }
    try {
      model = drawn
      world.scene.add(drawn)
      // The user sees it: a picture painted live on its models shows here too.
      modelLoaded(built.manifest, drawn, world.scene)
      // Models went at show; only the meshes follow the load.
      cover([...covered])
      world.invalidate()
    } catch (error) {
      // Added, then failed: what was added goes, or the world would be drawn twice.
      unload()
      failed(built, mine, error)
    }
  }

  /** The world is not drawn: its actors get their models back, and the next show asks again. */
  const failed = (built: BuiltWorldShown, mine: number, error: unknown) => {
    // A load superseded since is no one's fault now: it says nothing.
    if (mine !== serial) return
    writeLog('warning', 'engine', `${built.manifest}: ${messageOf(error)}`)
    failedKey = key
    key = ''
    const given = [...covered]
    covered = new Set()
    rebuild(given)
    cover(given)
  }

  return {
    covers: id => covered.has(id),
    hides: id => model !== null && covered.has(id),
    show(asked) {
      const was = covered
      const askedKey = asked ? `${asked.manifest}?${asked.revision}` : ''
      // A build that failed to load is not asked again until it changes: its actors keep their
      // models, with no rebuild at each edit.
      if (askedKey !== failedKey) failedKey = ''
      const built = askedKey === failedKey ? null : asked
      covered = new Set(built?.actors ?? [])
      const changed = changedMembers(was, covered)
      // The meshes to cover again: those the world draws now or no longer does, while it is
      // loaded; a world replaced draws none of its actors, whose meshes are drawn meanwhile.
      const nextKey = built ? askedKey : ''
      const replaced = nextKey !== key
      const meshes = model === null ? [] : replaced ? [...was] : changed
      if (replaced) {
        key = nextKey
        const mine = ++serial
        unload()
        if (built) void draw(built, mine)
      }
      // Their own models go once the world is asked, so the world holds the chain.
      if (changed.length) rebuild(changed)
      if (meshes.length) cover(meshes)
    },
  }
}
