import { loadEngine, type Engine } from '@/engine/loadEngine'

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

/** Whether a maker was called with nothing at all: an object made to try fields on or to read a
 *  default off (`madeAfresh`), never a build's, which always gives its parameters. */
export const isTrial = (parameters: object | undefined): boolean => parameters === undefined
