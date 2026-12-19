import type { LoadedModel } from 'trillion3d'
import { createMountedHost } from '@/helpers/hostRegistry'

/**
 * Where the runtime says a model was loaded, its world closed, or its compile refused as stale,
 * for the editor to follow (`features/image/liveModelImages`, the pictures painted live;
 * `features/compile/staleModels`, the compiles made again). The runtime is bundled into the
 * exported game, which paints nothing and compiles nothing: this is all of it that reaches the
 * player, calls that do nothing until an editor listens.
 */

type ModelWatcher = {
  /** `model` was loaded from the manifest at `manifest`, into the scene `owner`. */
  loaded(manifest: string, model: LoadedModel, owner: object): void
  /** The world whose scene is `owner` is gone, its models with it. */
  closed(owner: object): void
}

const watcher = createMountedHost<ModelWatcher>()

/** Follows the models loaded from now on, until the call it answers; the one before is let go. */
export const watchModels = watcher.hold

/** A model loaded from `manifest` (a project path) into the scene `owner`. */
export function modelLoaded(manifest: string, model: LoadedModel, owner: object): void {
  watcher.get()?.loaded(manifest, model, owner)
}

/** The world of the scene `owner` was disposed: its models are gone. */
export function worldClosed(owner: object): void {
  watcher.get()?.closed(owner)
}

const stale = createMountedHost<(manifest: string, error: unknown) => void>()

/** Follows the models refused as stale from now on, until the call it answers. */
export const watchStaleModels = stale.hold

/** The model at `manifest` (a project path) was compiled by an older compiler than the engine
 *  reads: its cache was refused whole (`STALE_CACHE`), `error` says how. Answers whether an
 *  editor follows it: the exported game, which compiles nothing, says it in the console. */
export function modelStale(manifest: string, error: unknown): boolean {
  const follower = stale.get()
  follower?.(manifest, error)
  return !!follower
}
