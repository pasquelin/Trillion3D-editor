import type { LoadedModel, World } from 'trillion3d'
import { vi } from 'vitest'
import { loadFilmCamera, loadEngine, type Engine } from '@/engine/loadEngine'

/** The bundle beside the sources, by their own file's address: under jsdom, `new URL` would read
 *  a relative path against the page's address, which no module loader takes. */
const BUNDLE = `${import.meta.url.slice(0, import.meta.url.lastIndexOf('/src/'))}/public/engine/engine.js`

/**
 * The engine's own runtime, from the bundle the editor serves (`pnpm engine:build`): what a suite
 * of object maths runs on, since `attach` and the world reads are the engine's, and a stand-in
 * would only test itself. It loads without a GPU. Imported itself, never through `loadEngine`,
 * which a suite may mock; `loadEngine` is still asked for it, so the code under test finds its
 * fields by name (`fieldsByName`).
 */
export const testEngine: Engine = await import(/* @vite-ignore */ BUNDLE)
await loadEngine(BUNDLE)
// A lens is read through the film camera, fetched apart from the engine (`loadFilmCamera`).
await loadFilmCamera(testEngine)

/** Whether a material's maker was called with nothing at all: one made to try fields on or to read
 *  a default off (`madeAfresh`), never one a level or a material file builds, which is given its
 *  parameters. */
export const isTrial = (parameters: object | undefined): boolean => parameters === undefined

/** A compiled model as `scene.load` gives one: a group the runtime tells apart as one by
 *  `isLoadedModel` (`modelIn`), its `destroy` heard. */
export function compiledModel() {
  const group = testEngine.object.group()
  Object.defineProperty(group, 'isLoadedModel', { value: true })
  // `as`: a group standing for the model, which the runtime tells apart by `isLoadedModel` alone.
  return { model: group as unknown as LoadedModel, destroyed: vi.spyOn(group, 'destroy') }
}

/** The members of a world a view's display mode writes (`displayMode.ts`): its scene, its
 *  diagnostic edges, a frame asked. */
export function displayWorld(): World {
  // `as`: what a display reads of a world; the rest is never reached.
  return {
    scene: new testEngine.Scene(),
    diagnostic: { meshEdges: null },
    invalidate: () => undefined,
  } as unknown as World
}
