import type { LoadedModel } from 'trillion3d'
import { createMountedHost } from '@/helpers/hostRegistry'

/**
 * Where the runtime says a model was loaded or its world closed, for the editor to follow
 * (`features/image/liveModelImages`, the pictures painted live). The runtime is bundled into the
 * exported game, which paints nothing: this is all of it that reaches the player, a pair of calls
 * that do nothing until an editor listens.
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
