/**
 * The model compiler a page runs (`prepareInBrowser`, docs/compiler/in-a-browser.md of the engine):
 * `trillion3d-compiler.wasm`, published beside `engine.js` with its two workers. The engine does
 * not commit it — `pnpm run build:compiler-wasm` builds it in an engine checkout, with wasi-sdk —,
 * so the pinned checkout has none: it is taken from `TRILLION3D_COMPILER_WASM`, the checkout, then
 * the engine repository named by the pin.
 *
 * A module built from other compiler sources than the pinned engine's is refused. Its build hashes
 * every source it compiles into its `implementationHash` (`build.rs` of `asset-compiler-rust`),
 * which `--version` prints; `--build-inputs` prints the files hashed. The same hash made from those
 * files as the pinned commit holds them must be the module's. The module answers both in Node, run
 * by the engine's own host (`compilerHost.ts`), in a fraction of a second.
 *
 *   TRILLION3D_COMPILER_WASM=<file>   the module to publish
 *   TRILLION3D_COMPILER_WASM=none     publish without it: models then compile through the bridge
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { posix, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'
import { isPlainRecord, messageOf } from '../src/shared/guards.ts'
import { ENGINE, pinnedEngine } from './engine.ts'

export const COMPILER_MODULE = 'trillion3d-compiler.wasm'
/** The workers `prepareInBrowser` starts beside the engine's module. */
const COMPILER_WORKERS = ['compiler/compilerHostWorker.ts', 'compiler/compilerThreadWorker.ts']
/** What a game never runs: an export leaves these out of the engine folder it copies. */
export const COMPILER_FILES = new Set([
  COMPILER_MODULE,
  ...COMPILER_WORKERS.map(worker => posix.basename(worker).replace(/\.ts$/, '.js')),
])

const CRATE = 'packages/asset-compiler-rust'
const PHYSICS = 'packages/physics-jolt-wasm'
const JOLT = 'JoltPhysics'
const IN_CHECKOUT = `packages/sdk-browser/src/compiler/${COMPILER_MODULE}`
const OPT_OUT = 'none'

/** What `engine.json` says of the published module, which the editor reads before a compile. */
type CompilerModule = {
  file: string
  compilerVersion: string
  implementationHash: string
  bytes: number
}

/** Where the module may be, in order: the variable's file, the checkout's, the repository's. */
export function compilerCandidates(variable: string | undefined, repository: string): string[] {
  if (variable) return [resolve(variable)]
  const candidates = [resolve(ENGINE, IN_CHECKOUT)]
  // A repository named by URL has no built file to read.
  if (repository.startsWith('/')) candidates.push(resolve(repository, IN_CHECKOUT))
  return candidates
}

/**
 * The implementation hash of `files` (paths from the compiler's crate, in the order the build
 * hashes them) as `read` gives their bytes, and the physics engine's commit: `build.rs`'s.
 */
export function implementationHash(
  files: readonly string[],
  read: (path: string) => Uint8Array,
  jolt: string,
): string {
  const digest = createHash('sha256')
  for (const path of files) {
    digest.update(path)
    digest.update(new Uint8Array([0]))
    digest.update(read(path))
  }
  digest.update(jolt)
  return digest.digest('hex')
}

/** The lines of `--build-inputs` the build hashed: the crate folders, ending in `/`, left out. */
export const hashedInputs = (listing: string): string[] =>
  listing
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.endsWith('/'))

const git = (...args: string[]) =>
  execFileSync('git', ['-C', ENGINE, ...args], { maxBuffer: 1 << 28, stdio: 'pipe' })

/**
 * A file of the compiler's sources as the checkout holds it: on its disk, or, outside the sparse
 * folders (`.cargo/`), from its commit.
 */
function checkoutFile(path: string): Uint8Array {
  const repositoryPath = posix.normalize(posix.join(CRATE, path))
  const disk = resolve(ENGINE, repositoryPath)
  return existsSync(disk) ? readFileSync(disk) : git('show', `HEAD:${repositoryPath}`)
}

/** The physics engine's commit as the build reads it: its checked-out sources, else the one the
 *  physics library at `library` records (the editor fetches the library without them). */
export function joltCommit(library = resolve(ENGINE, PHYSICS)): string {
  const read = (folder: string, revision: string) =>
    execFileSync('git', ['-C', folder, 'rev-parse', revision], { encoding: 'utf8' }).trim()
  const sources = resolve(library, JOLT)
  if (existsSync(resolve(sources, 'Jolt/Jolt.h'))) return read(sources, 'HEAD')
  return read(library, `HEAD:${JOLT}`)
}

const engineModule = (path: string) =>
  pathToFileURL(resolve(ENGINE, 'packages/sdk-browser/src', path)).href

/** What this script uses of the engine's host (`compilerHost.ts`, `wasm/wasmMemory.ts`): the editor
 *  never type-checks the engine's sources, which follow the engine's own settings. */
type ThreadEnd = { thread: number; trap?: string }
type EngineHost = {
  runCompilerHost(
    job: {
      module: object
      memory: unknown
      args: string[]
      inputs: never[]
      output: string
    },
    port: {
      startThread(start: ThreadEnd, ended: (end: ThreadEnd) => void): { terminate(): void }
      output(fd: 1 | 2, text: string): void
    },
  ): { done: Promise<{ exit: number; trap?: string; memoryRefused?: number }> }
}
/** The pages the module's imported memory starts and ends at: a version query runs within them. */
type EngineMemory = { memoryLimits(bytes: ArrayBuffer): unknown }

/** Node's WebAssembly, which its declarations leave out of a configuration without the DOM. */
const nodeWasm = () =>
  (globalThis as unknown as { WebAssembly: { compile(bytes: ArrayBuffer): Promise<object> } })
    .WebAssembly

/** One thread of the module in a Node worker, as `compilerThreadWorker.ts` runs one in a page. */
const THREAD = `
const { parentPort } = require('node:worker_threads')
parentPort.once('message', async start => {
  const { runThread } = await import(${JSON.stringify(engineModule('compiler/compilerThread.ts'))})
  parentPort.postMessage(runThread(start))
})`

/** What the module writes out when run with `args` (and no file), by the engine's host. */
async function moduleOutput(bytes: Uint8Array, args: string[]): Promise<string> {
  // The engine's TypeScript, which Node runs as it is: typed by the surface this script uses.
  const [host, pages] = (await Promise.all([
    import(engineModule('compiler/compilerHost.ts')),
    import(engineModule('wasm/wasmMemory.ts')),
  ])) as [EngineHost, EngineMemory]
  const buffer = bytes.slice().buffer
  const module = await nodeWasm().compile(buffer)
  let out = ''
  const run = host.runCompilerHost(
    { module, memory: pages.memoryLimits(buffer), args, inputs: [], output: '/out' },
    {
      startThread(start, ended) {
        const worker = new Worker(THREAD, { eval: true })
        worker.once('message', ended)
        worker.once('error', error => ended({ thread: start.thread, trap: String(error) }))
        worker.postMessage(start)
        return { terminate: () => void worker.terminate() }
      },
      output: (fd, text) => {
        if (fd === 1) out += text
      },
    },
  )
  const end = await run.done
  // Never started: the memory it asks for was refused, which its exit alone would not say.
  if (end.memoryRefused !== undefined)
    throw new Error(
      `${COMPILER_MODULE} ${args.join(' ')} never ran: its ${end.memoryRefused} bytes of memory were refused`,
    )
  if (end.exit !== 0 || end.trap)
    throw new Error(`${COMPILER_MODULE} ${args.join(' ')} stopped: ${end.trap ?? end.exit}`)
  return out
}

/** The module at `path`, checked against the pinned sources; throws when it was built from others. */
async function checkedCompiler(path: string): Promise<CompilerModule> {
  const bytes = new Uint8Array(await readFile(path))
  let told: Record<string, unknown> = {}
  let inputs: string[] = []
  try {
    const version: unknown = JSON.parse(await moduleOutput(bytes, ['--version']))
    if (isPlainRecord(version)) told = version
    inputs = hashedInputs(await moduleOutput(bytes, ['--build-inputs']))
  } catch (error) {
    throw new Error(`${path} is no model compiler of the engine: ${messageOf(error)}`)
  }
  const builtFrom = told.implementationHash
  if (typeof builtFrom !== 'string')
    throw new Error(
      `${path} is no model compiler of the engine: --version printed no implementationHash`,
    )
  let pinned: string
  try {
    pinned = implementationHash(inputs, checkoutFile, joltCommit())
  } catch (error) {
    // A file the module was built from is not in the pinned sources: another compiler.
    pinned = `none (${messageOf(error).split('\n')[0]})`
  }
  if (pinned !== builtFrom)
    throw new Error(
      [
        `${path} was built from other compiler sources than the pinned engine ${pinnedEngine().commit}:`,
        `its implementation hash is ${builtFrom}, the pinned sources give ${pinned}.`,
        `Rebuild it at that commit in the engine (pnpm run build:compiler-wasm, wasi-sdk), or set`,
        `TRILLION3D_COMPILER_WASM to a matching build (or to "${OPT_OUT}" to publish the editor`,
        `without it: models then compile through the bridge). An editor never ships a mismatched module.`,
      ].join('\n'),
    )
  return {
    file: COMPILER_MODULE,
    compilerVersion: typeof told.compilerVersion === 'string' ? told.compilerVersion : '?',
    implementationHash: builtFrom,
    bytes: bytes.length,
  }
}

/**
 * The compiler's module to publish, checked against the pinned sources; null when
 * `TRILLION3D_COMPILER_WASM` is `none`. Throws, saying where it looked and how to build one, when
 * there is none, and when none found matches the pinned engine.
 */
export async function pinnedCompiler(): Promise<{ path: string; module: CompilerModule } | null> {
  const variable = process.env.TRILLION3D_COMPILER_WASM
  if (variable === OPT_OUT) return null
  const { commit, repository } = pinnedEngine()
  const candidates = compilerCandidates(variable, repository)
  const found = candidates.filter(path => existsSync(path))
  if (!found.length)
    throw new Error(
      [
        `No ${COMPILER_MODULE} to publish: the model compiler a page runs is not in the engine's`,
        `repository; build it in an engine checkout at ${commit} (pnpm run build:compiler-wasm,`,
        `which needs wasi-sdk: docs/compiler/in-a-browser.md of the engine).`,
        `Looked in: ${candidates.join(', ')}.`,
        `TRILLION3D_COMPILER_WASM=<file> names one; TRILLION3D_COMPILER_WASM=${OPT_OUT} publishes`,
        `the editor without it (models then compile through the bridge).`,
      ].join('\n'),
    )
  const refusals: string[] = []
  for (const path of found) {
    try {
      return { path, module: await checkedCompiler(path) }
    } catch (error) {
      refusals.push(messageOf(error))
    }
  }
  throw new Error(refusals.join('\n\n'))
}
