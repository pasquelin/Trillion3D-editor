import { build, type Metafile } from 'esbuild'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { FAMILY_MODULES, type Family } from '#engine/scripts/build/bundle-fold.ts'
import { MODULE_FILES } from '#engine/scripts/build/module-files.ts'
import { BROWSER_BUNDLE, ENGINE_SPLIT, engineModuleFiles } from './build-engine.ts'

/** A module's source, as the engine names it by its built `.js`. */
const sourceOf = (module: string) => module.replace(/\.js$/, '.ts')

/** Every family's module, a part of its own that nothing else imports, each one its words. */
const FAMILY_SOURCES: Record<string, string> = Object.fromEntries(
  Object.entries(FAMILY_MODULES).flatMap(([family, modules]) =>
    modules.map((module): [string, string] => [
      sourceOf(module),
      `export const family = '${family}'`,
    ]),
  ),
)

/**
 * A small engine built as `buildEngine` builds the real one: its page's module statically holds a
 * part, asks every family and a fallback of no family by dynamic imports; the physics' and the
 * stats' families share a part no world asks without them.
 */
const SOURCES: Record<string, string> = {
  ...FAMILY_SOURCES,
  'sdk/browser.ts': [
    "import { core } from '../sdk-browser/src/core.ts'",
    'export const start = () => core',
    ...Object.keys(FAMILY_SOURCES).map(
      (path, index) => `export const family${index} = () => import('../${path}')`,
    ),
    "export const fallback = () => import('../sdk-browser/src/fallback.ts')",
  ].join('\n'),
  'sdk-browser/src/core.ts': 'export const core = Math.random()',
  'sdk-browser/src/fallback.ts': 'export const fallback = Math.random()',
  'sdk-browser/src/shared.ts': 'export const shared = () => Math.random()',
  'sdk-browser/src/physics/session/session.ts': [
    "import { shared } from '../../shared.ts'",
    "import { core } from '../../core.ts'",
    'export const session = () => shared() + core',
  ].join('\n'),
  'sdk-browser/src/modules/stats/panel/panel.ts': [
    "import { shared } from '../../../shared.ts'",
    'export const panel = () => shared() * 2',
  ].join('\n'),
}

// Real: the bundler names what it read by its real path, and the temporary folder is a link.
const root = realpathSync(mkdtempSync(join(tmpdir(), 'engine-modules-')))
afterAll(() => rmSync(root, { recursive: true, force: true }))

async function builtModules() {
  const packages = join(root, 'packages')
  for (const [path, text] of Object.entries(SOURCES)) {
    mkdirSync(dirname(join(packages, path)), { recursive: true })
    writeFileSync(join(packages, path), text)
  }
  const outdir = join(root, 'out')
  const built = await build({
    ...BROWSER_BUNDLE,
    ...ENGINE_SPLIT,
    outdir,
    entryPoints: { engine: join(packages, 'sdk/browser.ts') },
    absWorkingDir: root,
    metafile: true,
  })
  return engineModuleFiles(built.metafile, root, outdir, packages)
}

/** A chunk's name without its hash. */
const unhashed = (file: string) => file.replace(/-[A-Z0-9]{8}\.js$/, '.js')

/** The chunk of each family's module, with the module that asks it: the engine's own table
 *  (`MODULE_FILES`), so a module or a family the engine adds is expected as it lands. */
const FAMILY_CHUNKS: Record<string, string[]> = Object.fromEntries(
  Object.entries(MODULE_FILES).flatMap(([module, files]) => {
    const families: readonly Family[] = files.families
    return families.flatMap(family =>
      FAMILY_MODULES[family].map((path): [string, string[]] => [
        `chunk-${basename(path, '.js')}.js`,
        [module],
      ]),
    )
  }),
)

describe('engineModuleFiles', () => {
  it('lists each file of the build only modules ask, with every module that asks it', async () => {
    const listed = await builtModules()
    const chunks = Object.entries(listed)
      .filter(([file]) => file.startsWith('chunk-'))
      .map(([file, modules]): [string, string[]] => [unhashed(file), modules])
    expect(FAMILY_CHUNKS).toMatchObject({
      'chunk-panel.js': ['stats'],
      'chunk-session.js': ['physics'],
      'chunk-grassCode.js': ['terrain'],
      'chunk-transformCode.js': ['guides'],
    })
    expect(Object.fromEntries(chunks)).toEqual({
      // The part the two families share stays while either runs.
      'chunk-chunk.js': ['physics', 'stats'],
      // Each family of a module by its module; every family of none, every world asks.
      ...FAMILY_CHUNKS,
    })
    // A worker and a resource, by the name they take beside the engine, with their module.
    expect(listed['physicsWorker.js']).toEqual(['physics'])
    expect(listed['joltPhysics.wasm']).toEqual(['physics'])
    expect(listed['cloudNoise.bin']).toEqual(['sky'])
    // What every world asks — the page's module and what it holds, a fallback of no family — and
    // the source maps never list.
    expect(
      Object.keys(listed).filter(file => file.startsWith('engine') || file.endsWith('.map')),
    ).toEqual([])
  })

  // Unrooted, what a family every world asks imports would count as the files of the module whose
  // code reaches it: an invariant of the build, refused by name rather than left to chance.
  it('refuses a build that made no chunk of a family, naming it', () => {
    const output: Metafile['outputs'][string] = { bytes: 0, inputs: {}, imports: [], exports: [] }
    const chunks = Object.fromEntries(
      Object.entries(FAMILY_MODULES)
        .filter(([family]) => family !== 'ragdoll')
        .flatMap(([, modules]) =>
          modules.map((module): [string, typeof output] => [
            `out/${module}`,
            { ...output, entryPoint: module },
          ]),
        ),
    )
    const outputs = { 'out/engine.js': output, ...chunks }
    expect(() => engineModuleFiles({ outputs }, root, join(root, 'out'), root)).toThrow(
      /family ragdoll/,
    )
  })
})
