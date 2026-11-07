/**
 * The pinned engine (`.engine/`, `scripts/engine.ts`) as the browser loads it, written to
 * `public/engine/`: `engine.js` (the public browser facade, `packages/sdk/browser.ts`) with its
 * chunks, the workers it starts beside itself (`besideModule`), and the binary resources it
 * fetches by `new URL('./x', import.meta.url)`. The editor and every exported game load this
 * same folder; Vite never bundles the engine, whose worker and resource URLs it cannot see.
 *
 *   pnpm engine:build
 */
import { build, type BuildOptions } from 'esbuild'
import { copyFile, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, relative, resolve, sep } from 'node:path'
import { ENGINE, ROOT, pinnedEngine } from './engine.ts'
import {
  COMPILER_FILES,
  COMPILER_MODULE,
  COMPILER_WORKERS,
  pinnedCompiler,
} from './engine-compiler.ts'

const ENGINE_OUT = resolve(ROOT, 'public/engine')

const sdk = (path: string) => resolve(ENGINE, 'packages/sdk-browser/src', path)

const WORKERS = [
  'geometry/work/pageWorker.ts',
  'geometry/integration/pageIntegrationWorker.ts',
  'physics/physicsWorker.ts',
  'session/world/benchmarkWorker.ts',
  ...COMPILER_WORKERS,
]

const RESOURCES = [
  'wasm/kernels.wasm',
  'gpu/noise/blueNoise.bin',
  'lighting/direct/skinTable.bin',
  'modules/sky/clouds/cloudPattern.bin',
  'modules/sky/clouds/cloudNoise.bin',
  'physics/joltPhysics.wasm',
  'physics/joltPhysicsThreads.wasm',
]

/** How a runtime folder is bundled for the page: the engine here, the player in `build-player`. */
export const BROWSER_BUNDLE: BuildOptions = {
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  sourcemap: true,
  logLevel: 'warning',
}

async function buildEngine(outdir = ENGINE_OUT) {
  // Checked before the folder goes: a refused module leaves the previous engine served.
  const compiler = await pinnedCompiler()
  await rm(outdir, { recursive: true, force: true })
  await mkdir(outdir, { recursive: true })
  const common: BuildOptions = { ...BROWSER_BUNDLE, outdir }
  await Promise.all([
    build({
      ...common,
      entryPoints: { engine: resolve(ENGINE, 'packages/sdk/browser.ts') },
      splitting: true,
      chunkNames: 'chunk-[name]-[hash]',
    }),
    // A worker runs alone: nothing it holds is shared with the page's module.
    build({ ...common, entryNames: '[name]', entryPoints: WORKERS.map(sdk) }),
  ])
  for (const resource of RESOURCES)
    await copyFile(sdk(resource), resolve(outdir, basename(resource)))
  if (compiler) await copyFile(compiler.path, resolve(outdir, COMPILER_MODULE))
  await copyFile(
    resolve(ENGINE, 'THIRD_PARTY_NOTICES.md'),
    resolve(outdir, 'THIRD_PARTY_NOTICES.md'),
  )
  // `compiler` tells the editor whether a page compiles models (`features/compile/pageCompile.ts`).
  const stamp = {
    commit: pinnedEngine().commit,
    builtAt: new Date().toISOString(),
    compiler: compiler?.module ?? null,
  }
  await writeFile(resolve(outdir, 'engine.json'), JSON.stringify(stamp, null, 2))
  // A game never compiles a model: its export leaves the 17 MB module with the editor.
  await writeFileList(outdir, path => COMPILER_FILES.has(path.replace(/\.map$/, '')))
}

/**
 * `files.json`: every file of a runtime folder, `/`-separated, so a web export can copy it whole;
 * those whose path `skip` answers for left out.
 */
export async function writeFileList(outdir: string, skip: (path: string) => boolean = () => false) {
  const entries = await readdir(outdir, { recursive: true, withFileTypes: true })
  const files = entries
    .filter(entry => entry.isFile() && entry.name !== 'files.json')
    .map(entry => relative(outdir, resolve(entry.parentPath, entry.name)).split(sep).join('/'))
    .filter(path => !skip(path))
    .sort()
  await writeFile(resolve(outdir, 'files.json'), `${JSON.stringify(files, null, 2)}\n`)
}

if (import.meta.main) {
  const started = performance.now()
  await buildEngine()
  console.log(`engine built in ${Math.round(performance.now() - started)} ms → ${ENGINE_OUT}`)
  if (process.env.TRILLION3D_COMPILER_WASM === 'none')
    console.warn(
      'model compiler left out (TRILLION3D_COMPILER_WASM=none): pages compile through the bridge',
    )
}
