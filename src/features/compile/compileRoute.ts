import { z } from 'zod'

/**
 * Where a model compiles: in the page, by the engine's compiler built for WebAssembly
 * (`pageCompile.ts`), or on this machine, by the native compiler the MCP bridge runs
 * (`bridge/compile.ts`). The page by default — a visitor of the published editor has nothing to
 * install —, the bridge when it is asked for, or when the page cannot and the bridge can. Pure:
 * the facts are read by the caller.
 */

export type Runner = 'page' | 'bridge'

/** How an agent asks where a compile runs. */
export const RUNNER = z
  .enum(['page', 'bridge'])
  .optional()
  .describe(
    'Where it compiles: "page" (in the browser, nothing to install), "bridge" (the native compiler the MCP bridge runs on this machine: more memory, every core). Left out: the page, or the bridge when the page cannot.',
  )

/** What an agent's description of a compile action says of where it runs. */
export const RUNNER_NOTE =
  'It compiles in the page by default (the engine compiler built for WebAssembly, fetched with the first compile; HLOD bakes on the page GPU), with no bridge needed; on the MCP bridge when runner is "bridge", or when the page cannot (no in-page compiler published, page not cross-origin isolated, HLOD without WebGPU, out of memory) and the bridge has its compiler: the job log says why.'

/** Why the page cannot compile: the editor was published without the compiler's module, the page
 *  is not cross-origin isolated (its threads share one memory), the browser lacks
 *  `Atomics.waitAsync` (the host waits with it). */
export type PageBlock = 'noModule' | 'notIsolated' | 'noWaitAsync'

/** The bridge as a compile sees it: not connected, connected without a compiler, or ready. */
export type BridgeCompiler = 'none' | 'noCompiler' | 'ready'

/** Why a job runs on the bridge: asked, or what the page lacks (`noGpu`: an HLOD without
 *  WebGPU). A failure in the page for want of memory or of a GPU moves it there too (`jobs.ts`). */
export type BridgeReason = 'asked' | PageBlock | 'noGpu' | 'memory' | 'gpu'

export type CompileFacts = {
  /** What the request asked for; none lets the editor choose. */
  asked: Runner | null
  page: PageBlock | null
  /** The options build HLODs, which bake on a GPU. */
  hlod: boolean
  /** The engine can draw with WebGPU on this page (`webGpuRefusal`); true, unasked, when the route
   *  does not read it (`readsGpu`). */
  gpu: boolean
  bridge: BridgeCompiler
}

/** The facts that say whether a route reads `gpu`, known before the engine is asked. */
export type GpuQuestion = Pick<CompileFacts, 'asked' | 'page' | 'hlod'>

/**
 * Whether a route reads `gpu`: for HLODs that would bake in a page able to compile, not on a bridge
 * asked for. `routeCompile` decides by it and so does the caller that asks the engine (`jobs.ts`),
 * so the engine is asked exactly when its answer is read.
 */
export const readsGpu = ({ asked, page, hlod }: GpuQuestion): boolean =>
  hlod && asked !== 'bridge' && page === null

type Route = { runner: 'page' } | { runner: 'bridge'; reason: BridgeReason } | { refused: string }

/** Why the page cannot compile, in the words an agent reads. */
export const PAGE_BLOCKS: Record<PageBlock | 'noGpu', string> = {
  noModule:
    'the editor was published without the in-page compiler (trillion3d-compiler.wasm, which `pnpm engine:build` publishes)',
  notIsolated:
    'the page is not cross-origin isolated (its server must send Cross-Origin-Opener-Policy: same-origin and Cross-Origin-Embedder-Policy: credentialless or require-corp)',
  noWaitAsync: 'this browser has no Atomics.waitAsync',
  noGpu:
    'this model builds HLODs, which bake on a GPU, and the engine cannot draw with WebGPU on this page',
}

const NO_BRIDGE = 'start the MCP bridge (`pnpm bridge`, or `pnpm mcp`) to compile on this machine'
const BRIDGE_ONLY: Record<Exclude<BridgeCompiler, 'ready'>, string> = {
  none: `runner "bridge" needs the MCP bridge: ${NO_BRIDGE}, or leave runner out to compile in the page`,
  noCompiler:
    'runner "bridge" needs the native model compiler, which the bridge did not find: build it in the Trillion3D checkout (pnpm run build:native) or set TRILLION3D_COMPILER_BIN, or leave runner out to compile in the page',
}

export function routeCompile(facts: CompileFacts): Route {
  const { asked, bridge } = facts
  if (asked === 'bridge')
    return bridge === 'ready'
      ? { runner: 'bridge', reason: 'asked' }
      : { refused: BRIDGE_ONLY[bridge] }
  const block = facts.page ?? (readsGpu(facts) && !facts.gpu ? 'noGpu' : null)
  if (!block) return { runner: 'page' }
  if (asked === null && bridge === 'ready') return { runner: 'bridge', reason: block }
  const why = `This page cannot compile the model: ${PAGE_BLOCKS[block]}`
  return { refused: asked === 'page' ? why : `${why}; ${NO_BRIDGE}.` }
}
