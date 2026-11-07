import type { Engine } from '@/engine/loadEngine'

/**
 * The engine's own runtime, from the bundle the editor serves (`pnpm engine:build`): what a suite
 * of object maths runs on, since `attach` and the world reads are the engine's, and a stand-in
 * would only test itself. It loads without a GPU.
 */
export const testEngine: Engine = await import(
  /* @vite-ignore */ new URL('../../public/engine/engine.js', import.meta.url).href
)
