/**
 * The exported game's runtime (`src/runtime/player.ts`) as one browser module, written to
 * `public/player/` with a `files.json` listing it: the export copies that folder beside the
 * engine. The engine itself is not bundled: the player imports `../engine/engine.js` at run time.
 * Its stamp (`player-stamp.ts`) lets the dev server and `vite build` rebuild it once stale.
 *
 *   pnpm player:build
 */
import { build, type Plugin } from 'esbuild'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { BROWSER_BUNDLE, writeFileList } from './build-engine.ts'
import { ROOT } from './engine.ts'
import { PLAYER_STAMP, stampOf } from './player-stamp.ts'

const PLAYER_OUT = resolve(ROOT, 'public/player')

const SRC = resolve(ROOT, 'src')

/** What decides the bundle besides the files it reads: these scripts' options. */
const BUILD_SCRIPTS = ['scripts/build-player.ts', 'scripts/build-engine.ts']

/** The editor's aliases (`vite.config.ts`), and a refusal for any value taken from the engine. */
const editorImports: Plugin = {
  name: 'editor-imports',
  setup(context) {
    context.onResolve({ filter: /^@(shared)?\// }, async args => {
      const inside = args.path.startsWith('@shared/')
        ? `shared/${args.path.slice(8)}`
        : args.path.slice(2)
      const found = await context.resolve(`./${inside}`, { kind: args.kind, resolveDir: SRC })
      return found.errors.length ? { errors: found.errors } : { path: found.path }
    })
    context.onResolve({ filter: /^(trillion3d|@game)$/ }, args => ({
      errors: [
        {
          text: `${args.importer} imports a value from ${args.path}: the player may only import its types (the engine is loaded at run time).`,
        },
      ],
    }))
  },
}

async function buildPlayer(outdir = PLAYER_OUT) {
  await rm(outdir, { recursive: true, force: true })
  await mkdir(outdir, { recursive: true })
  const { metafile } = await build({
    ...BROWSER_BUNDLE,
    entryPoints: { player: resolve(SRC, 'runtime/player.ts') },
    outdir,
    absWorkingDir: ROOT,
    metafile: true,
    plugins: [editorImports],
    // What `import.meta.env` is under Vite, for any shared module that reads it.
    define: {
      'import.meta.env.BASE_URL': '"./"',
      'import.meta.env.DEV': 'false',
      'import.meta.env.PROD': 'true',
      'import.meta.env.MODE': '"production"',
    },
    legalComments: 'none',
  })
  // esbuild names its inputs from `absWorkingDir`; a virtual one (no file) has nothing to hash.
  const read = [...Object.keys(metafile.inputs), ...BUILD_SCRIPTS].filter(path =>
    existsSync(resolve(ROOT, path)),
  )
  const stamp = stampOf(read, path => readFileSync(resolve(ROOT, path)))
  await writeFile(resolve(outdir, PLAYER_STAMP), `${JSON.stringify(stamp, null, 2)}\n`)
  await writeFileList(outdir, name => name === PLAYER_STAMP)
}

if (import.meta.main) {
  const started = performance.now()
  await buildPlayer()
  console.log(`player built in ${Math.round(performance.now() - started)} ms → ${PLAYER_OUT}`)
}
