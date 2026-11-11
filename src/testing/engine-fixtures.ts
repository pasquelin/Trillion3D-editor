import { loadEngine, type Engine } from '@/engine/loadEngine'

const BUNDLE = new URL('../../public/engine/engine.js', import.meta.url).href

/**
 * The engine's own runtime, from the bundle the editor serves (`pnpm engine:build`): what a suite
 * of object maths runs on, since `attach` and the world reads are the engine's, and a stand-in
 * would only test itself. It loads without a GPU. Imported itself, never through `loadEngine`,
 * which a suite may mock; `loadEngine` is still asked for it, so the code under test finds its
 * fields by name (`fieldsByName`).
 */
export const testEngine: Engine = await import(/* @vite-ignore */ BUNDLE)
await loadEngine(BUNDLE)
