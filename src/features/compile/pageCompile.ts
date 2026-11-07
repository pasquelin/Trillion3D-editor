import type {
  BrowserCompilation,
  BrowserListOptions,
  BrowserPrepareOptions,
  CompiledNodeList,
} from 'trillion3d'
import { editorUrl, loadEngine } from '@/engine/loadEngine'
import { isCompiledManifest } from '@/model/compiledModel'
import type { JsonValue } from '@/model/level'
import { sameBytes } from '@/project/fileOps'
import { compilerOnly } from '@shared/compilerOutput'
import { isPlainRecord, messageOf } from '@shared/guards'
import { BRIDGE_FIELDS } from './options'

/**
 * The model compiler in the page: the engine's native compiler built for WebAssembly
 * (`prepareInBrowser`, docs/compiler/in-a-browser.md of the engine), its threads workers, its HLOD
 * baked on the page's GPU. `scripts/engine-compiler.ts` publishes its 17 MB module beside the
 * engine, checked against the pinned engine, and says so in `engine.json`; the page fetches it with
 * its first compile, never before. Without HLOD, its folder is the native compiler's byte for byte.
 */

/** The module `scripts/engine-compiler.ts` publishes. */
const MODULE = 'trillion3d-compiler.wasm'
// The engine's bounds (`MAX_WASM_RAM_BUDGET_MB` of browserCompile, `MAX_THREADS` of compilerAbi),
// which its browser bundle does not export: the most a module addresses, the most threads a job
// takes. A project's defaults written for a machine may ask more.
export const PAGE_RAM_MB = 3584
const MAX_THREADS = 64

const engineFile = (name: string) => editorUrl(`engine/${name}`)

let adapter: Promise<boolean> | null = null

/** Whether the page has a WebGPU adapter, which an HLOD bakes on. */
export function pageHasGpu(): Promise<boolean> {
  adapter ??= (async () => {
    try {
      return Boolean(await navigator.gpu?.requestAdapter())
    } catch (error) {
      console.warn('[compile] no WebGPU adapter', error)
      return false
    }
  })()
  return adapter
}

/**
 * The options a page compile takes: the ones the editor sets itself left out, a memory or thread
 * count above what a page holds brought down to it; `lowered` names those brought down. The whole
 * model unless the options say otherwise, as the bridge's batch job compiles it (a batch job's
 * scope defaults to `full`, `prepare`'s to `slice`): a model lands in the same folder,
 * `native/full/`, whichever compiles it.
 */
export function pageOptions(options: Record<string, JsonValue>): {
  options: Record<string, JsonValue>
  lowered: string[]
} {
  const out: Record<string, JsonValue> = { scope: 'full' }
  const lowered: string[] = []
  const bounds: Record<string, number> = { ramBudgetMb: PAGE_RAM_MB, threads: MAX_THREADS }
  for (const [name, value] of Object.entries(options)) {
    if (BRIDGE_FIELDS.includes(name)) continue
    const bound = bounds[name]
    if (bound !== undefined && typeof value === 'number' && value > bound) {
      out[name] = bound
      lowered.push(name)
    } else out[name] = value
  }
  return { options: out, lowered }
}

export type PageRun = {
  /** The model's files, by path from its folder, and the one to compile among them. */
  files: ReadonlyMap<string, Uint8Array>
  main: string
  /** `pageOptions`'s. */
  options: Record<string, JsonValue>
  /** The model's previous folder, by path from the model's folder (`native/…`). */
  cache: ReadonlyMap<string, Uint8Array>
  signal: AbortSignal
  onEvent(event: Record<string, unknown>): void
}

export async function compileInPage(run: PageRun): Promise<BrowserCompilation> {
  const engine = await loadEngine()
  // The job's options are JSON the compiler checks itself (INVALID_OPTIONS), as the bridge's job
  // file is: the form and `compile.options` draw them from its own schema.
  const options = {
    ...run.options,
    resourceBaseUrl: './',
    cache: run.cache,
    signal: run.signal,
    onProgress: run.onEvent,
    compilerModule: engineFile(MODULE),
  } as BrowserPrepareOptions
  return engine.prepareInBrowser({ files: run.files, main: run.main }, options)
}

type PageListing = Pick<PageRun, 'files' | 'main' | 'options' | 'cache'>

/**
 * The nodes of a source as its compile publishes them, compiling nothing (`listNodesInBrowser`):
 * any format, converted as a compile converts it. `files` is the cache folder it ended with, the
 * conversion in it, which a compile handed it as `cache` does not do again.
 */
export async function listInPage(
  run: PageListing,
): Promise<CompiledNodeList & { files: Map<string, Uint8Array> }> {
  const engine = await loadEngine()
  // JSON the compiler checks itself, as a compile's options are (`compileInPage`).
  const options = {
    ...run.options,
    cache: run.cache,
    compilerModule: engineFile(MODULE),
  } as BrowserListOptions
  return engine.listNodesInBrowser({ files: run.files, main: run.main }, options)
}

/** What a page compile changes in the model's folder: the files new or changed, the old ones gone.
 *  A manifest always: its date says when the model was last compiled (`readModelSource`).
 *  The compiler's own files (its lock, its derived build cache) stay out, as the bridge leaves them. */
export function folderChanges(
  files: ReadonlyMap<string, Uint8Array>,
  previous: ReadonlyMap<string, Uint8Array>,
): { write: [string, Uint8Array][]; remove: string[] } {
  const same = (one: Uint8Array, other: Uint8Array | undefined) =>
    other !== undefined && sameBytes(one, other)
  const write = [...files].filter(
    ([path, bytes]) =>
      !compilerOnly(path) && (isCompiledManifest(path) || !same(bytes, previous.get(path))),
  )
  const kept = new Set([...files.keys()].filter(path => !compilerOnly(path)))
  return { write, remove: [...previous.keys()].filter(path => !kept.has(path)) }
}

/** What a failure in the page is, for the words the job gives and whether the bridge may do it. */
export type PageFailureKind =
  'cancelled' | 'memory' | 'gpu' | 'module' | 'platform' | 'options' | 'source' | 'other'

export type PageFailure = {
  kind: PageFailureKind
  /** The compiler's public id (`T3D-E004`) or code. */
  id: string | null
  message: string
  cause: string | null
  action: string | null
}

const KINDS: Record<string, PageFailureKind> = {
  CANCELLED: 'cancelled',
  RAM_ADMISSION_BUDGET_EXCEEDED: 'memory',
  IMPORT_OUT_OF_MEMORY: 'memory',
  'blend-too-large': 'memory',
  GPU_UNAVAILABLE: 'gpu',
  GPU_BAKE_FAILED: 'gpu',
  COMPILER_EXECUTABLE_MISSING: 'module',
  COMPILER_EXECUTABLE_NOT_EXECUTABLE: 'module',
  RESOURCE_HTTP_ERROR: 'module',
  COMPILER_PLATFORM_UNSUPPORTED: 'platform',
  INVALID_OPTIONS: 'options',
  INVALID_ARGS: 'options',
  INVALID_GLTF: 'source',
  INVALID_JSON: 'source',
  UNSUPPORTED_FORMAT: 'source',
  SOURCE_NOT_READY: 'source',
  SOURCE_HASH_MISMATCH: 'source',
  UNSUPPORTED_ACCESSOR: 'source',
  BUFFER_OUT_OF_BOUNDS: 'source',
  IMPORT_ERROR: 'source',
  IMPORT_UNSUPPORTED_VERSION: 'source',
  IMPORT_IO_ERROR: 'source',
  IMPORT_EMPTY: 'source',
  EMPTY_SLICE: 'source',
}

/**
 * What a page failure lacked that a machine has more of — memory, a GPU the native compiler opens
 * itself —, so that the bridge may take the job over; null otherwise. A memory budget the job set
 * itself, within a page's, would refuse it on the machine too.
 */
export function pageLacked(
  failure: PageFailure,
  ramBudgetMb: JsonValue | undefined,
): 'memory' | 'gpu' | null {
  if (failure.kind === 'gpu') return 'gpu'
  const own = typeof ramBudgetMb === 'number' && ramBudgetMb <= PAGE_RAM_MB
  return failure.kind === 'memory' && !own ? 'memory' : null
}

/** A module that cannot grow its memory traps, or fails to start its shared memory. */
const OUT_OF_MEMORY = /memory allocation|out of memory|could not allocate/i

const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)

/** A page compile's rejection as the job tells it: `EngineError`'s code and details read. */
export function pageFailure(error: unknown): PageFailure {
  const message = messageOf(error)
  const code = error instanceof Error && 'code' in error ? text(error.code) : null
  const details = error instanceof Error && 'details' in error ? error.details : null
  const told = isPlainRecord(details) ? details : {}
  const kind =
    (code ? KINDS[code] : undefined) ?? (OUT_OF_MEMORY.test(message) ? 'memory' : 'other')
  const id = text(told.id) ?? code
  // A printed code's message leads with its id and code, as the CLI prints it: said once, by `id`.
  const lead = `${text(told.id)} ${code}: `
  const own = message.startsWith(lead) ? message.slice(lead.length) : message
  return { kind, id, message: own, cause: text(told.cause), action: text(told.action) }
}
