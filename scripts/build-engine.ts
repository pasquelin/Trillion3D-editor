/**
 * The pinned engine (`.engine/`, `scripts/engine.ts`) as the browser loads it, written to
 * `public/engine/`: `engine.js` (the public browser facade, `packages/sdk/browser.ts`) with its
 * chunks, the workers it starts beside itself (`besideModule`), and the binary resources it
 * fetches by `new URL('./x', import.meta.url)`. The editor and every exported game load this
 * same folder; Vite never bundles the engine, whose worker and resource URLs it cannot see.
 * Beside them, `modules.json`: the files only modules ask, which a project's game leaves out
 * while its modules are off (`engineModuleFiles`).
 *
 *   pnpm engine:build
 */
import { build, type BuildOptions, type Metafile } from 'esbuild'
import { realpathSync } from 'node:fs'
import { copyFile, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, join, relative, resolve, sep } from 'node:path'
import { FAMILY_MODULES, type Family } from '#engine/scripts/build/bundle-fold.ts'
import { filesOfModules, moduleRoots } from '#engine/scripts/build/module-files.ts'
import { WORKERS as ENGINE_WORKERS } from '#engine/scripts/build/workers.ts'
import { MODULE_FILE_LIST } from '../src/features/export/layout.ts'
import { ENGINE, ROOT, pinnedEngine } from './engine.ts'
import { COMPILER_FILES, COMPILER_MODULE, pinnedCompiler } from './engine-compiler.ts'

const ENGINE_OUT = resolve(ROOT, 'public/engine')

const sdk = (path: string) => resolve(ENGINE, 'packages/sdk-browser/src', path)

/** The engine's workers, each from its entry module: the engine's own list, which names them as
 *  its `dist/` does (`sdk-browser/src/<path>.js`). A worker the engine moves or adds follows. */
const WORKERS = ENGINE_WORKERS.map(file =>
  file.replace(/^sdk-browser\/src\//, '').replace(/\.js$/, '.ts'),
)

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

/** The page's module, `engine.js`: the root every world asks first. */
const ENTRY = 'engine'

/** How the page's module is split: a chunk of each module a dynamic import asks, of each shared
 *  part, named after what it holds. */
export const ENGINE_SPLIT: BuildOptions = { splitting: true, chunkNames: 'chunk-[name]-[hash]' }

/** `path`, a file under `folder`, named as the folder's file list names it: `/`-separated. */
const under = (folder: string, path: string) => relative(folder, path).split(sep).join('/')

/** A source's path without its extension: the engine names a module by its built `.js`, the
 *  editor bundles its `.ts`. */
const extensionless = (path: string) => path.replace(/\.[cm]?[jt]s$/, '')

/**
 * The files of the engine's build at `outdir` only modules ask, each with the modules that ask it
 * — the engine's own table and rule (`MODULE_FILES`, `filesOfModules`), applied to this build: its
 * outputs as `metafile` lists them, paths read from `root` (the build's working folder), named
 * under `outdir`, from the page's module; a family by the chunk of its module, which a dynamic
 * import asks (`FAMILY_MODULES`, the engine's built `.js` paths, whose sources lie under
 * `packages`); a worker and a resource by the name they take in `outdir`.
 *
 * Throws, naming it, for a family of which the build made no chunk: unrooted, what that family
 * imports would count as the files of the one module whose code reaches it, and leave a game
 * whose other worlds still ask it.
 */
export function engineModuleFiles(
  metafile: Pick<Metafile, 'outputs'>,
  root: string,
  outdir: string,
  packages: string,
): Record<string, string[]> {
  const named = (path: string) => under(outdir, resolve(root, path))
  const outputs = Object.fromEntries(
    Object.entries(metafile.outputs).map(([file, { imports }]) => [
      named(file),
      {
        imports: imports.map(link => (link.external ? link : { ...link, path: named(link.path) })),
      },
    ]),
  )
  // The bundler reads a module through its real path: a linked engine (`TRILLION3D_ENGINE`) too.
  const sources = realpathSync(packages)
  const chunks = new Map(
    Object.entries(metafile.outputs).flatMap(([file, { entryPoint }]): [string, string][] =>
      entryPoint ? [[extensionless(resolve(root, entryPoint)), named(file)]] : [],
    ),
  )
  const chunkOf = (module: string) => chunks.get(extensionless(join(sources, module))) ?? []
  const familyChunks = (family: Family) => {
    const found = FAMILY_MODULES[family].flatMap(chunkOf)
    if (found.length === 0)
      throw new Error(
        `The engine's build made no chunk of its family ${family} (${FAMILY_MODULES[family].join(', ')}): the files only modules ask cannot be told apart.`,
      )
    return found
  }
  const beside = (path: string) => [basename(path)]
  return filesOfModules(
    outputs,
    moduleRoots(`${ENTRY}.js`, {
      family: familyChunks,
      worker: beside,
      resource: beside,
    }),
  )
}

async function buildEngine(outdir = ENGINE_OUT) {
  // Checked before the folder goes: a refused module leaves the previous engine served.
  const compiler = await pinnedCompiler()
  await rm(outdir, { recursive: true, force: true })
  await mkdir(outdir, { recursive: true })
  const common: BuildOptions = { ...BROWSER_BUNDLE, outdir }
  const [engine] = await Promise.all([
    build({
      ...common,
      ...ENGINE_SPLIT,
      entryPoints: { [ENTRY]: resolve(ENGINE, 'packages/sdk/browser.ts') },
      // What each file imports, read by `engineModuleFiles` from here.
      absWorkingDir: ROOT,
      metafile: true,
    }),
    // A worker runs alone: nothing it holds is shared with the page's module.
    build({ ...common, entryNames: '[name]', entryPoints: WORKERS.map(sdk) }),
  ])
  await writeFile(
    resolve(outdir, MODULE_FILE_LIST),
    JSON.stringify(
      engineModuleFiles(engine.metafile, ROOT, outdir, resolve(ENGINE, 'packages')),
      null,
      2,
    ),
  )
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
  // A game never compiles a model: its export leaves the 17 MB module with the editor. Nor does
  // it read which files its modules ask: the export reads that, by its name.
  await writeFileList(
    outdir,
    path => path === MODULE_FILE_LIST || COMPILER_FILES.has(path.replace(/\.map$/, '')),
  )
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
