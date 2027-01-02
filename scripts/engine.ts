/**
 * The Trillion3D engine the editor is built against, checked out under `.engine/` (ignored by
 * git) at the commit `package.json` pins (`trillion3d.commit`). Same contract as the Trillion3D
 * site: the editor reads the engine there and nowhere else, as `#engine/<path>`.
 *
 * `TRILLION3D_ENGINE=<folder>` links `.engine` to a local engine checkout instead, to work
 * against an engine being changed. Without it, the pinned commit comes back, from the folder
 * `package.json` names or from `TRILLION3D_REPOSITORY=<url>` on a machine without it, as the CI.
 *
 *   pnpm engine
 */
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, readlinkSync, symlinkSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const ROOT = resolve(import.meta.dirname, '..')
export const ENGINE = resolve(ROOT, '.engine')
/** The engine's declarations, which the editor's `tsconfig.json` maps `trillion3d` to. */
export const ENGINE_TYPES = resolve(ROOT, '.engine-types')
/**
 * Where the engine's scripts keep their scratch files, in the working copy itself: its
 * `node_modules`, `.engine` and `.engine-types` may be links to another checkout's, which are not
 * theirs to write in. This folder never is one.
 */
export const ENGINE_SCRATCH = resolve(ROOT, '.engine-scratch')

/**
 * The engine folders the editor reads: the browser SDK, its workers and WebAssembly, the maths;
 * and the engine's scripts, whole. The editor calls two of them, the build's lists, which say what
 * files each module alone asks (`build-engine.ts`), and the gate `check:joined` runs on the
 * editor's program; what those import among their neighbours is the engine's to choose.
 */
const SPARSE = ['packages', 'scripts']
/** The physics library, a submodule of the engine that the engine's own modules import. */
const PHYSICS = 'packages/physics-jolt-wasm'

type Pin = { repository: string; commit: string }

export function pinnedEngine(): Pin {
  const manifest: { trillion3d: Pin } = JSON.parse(
    readFileSync(resolve(ROOT, 'package.json'), 'utf8'),
  )
  const { repository, commit } = manifest.trillion3d
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('trillion3d.commit is not a full SHA')
  return { repository: process.env.TRILLION3D_REPOSITORY ?? repository, commit }
}

const git = (...args: string[]) =>
  execFileSync('git', ['-C', ENGINE, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()

const isLink = (path: string) => {
  try {
    return lstatSync(path).isSymbolicLink()
  } catch {
    return false
  }
}

/** A local path is fetched over `file://`, the only local transport that allows a shallow fetch. */
const remoteUrl = (repository: string) =>
  repository.startsWith('/') ? pathToFileURL(repository).href : repository

async function linkEngine(folder: string) {
  const target = resolve(folder)
  if (!existsSync(resolve(target, 'packages/sdk-browser/src/index.ts')))
    throw new Error(`TRILLION3D_ENGINE=${folder} is no Trillion3D checkout`)
  if (isLink(ENGINE) && resolve(ROOT, readlinkSync(ENGINE)) === target) return
  await rm(ENGINE, { recursive: true, force: true })
  symlinkSync(target, ENGINE, 'dir')
}

async function checkoutPinned() {
  const { repository, commit } = pinnedEngine()
  if (isLink(ENGINE) || (existsSync(ENGINE) && !existsSync(resolve(ENGINE, '.git'))))
    await rm(ENGINE, { recursive: true, force: true })
  if (!existsSync(ENGINE)) {
    execFileSync('git', ['init', '--quiet', ENGINE])
    git('remote', 'add', 'origin', remoteUrl(repository))
  }
  git('remote', 'set-url', 'origin', remoteUrl(repository))
  git('sparse-checkout', 'set', '--cone', ...SPARSE)
  let head = ''
  try {
    head = git('rev-parse', 'HEAD')
  } catch {
    // A fresh folder has no commit yet.
  }
  if (head !== commit) {
    git('fetch', '--quiet', '--depth', '1', '--filter=blob:none', 'origin', commit)
    git('checkout', '--quiet', '--detach', '--force', 'FETCH_HEAD')
  }
  // Not recursive: only the native compiler reads the library's own submodule, the Jolt sources.
  git('submodule', 'update', '--init', '--force', '--depth', '1', '--quiet', PHYSICS)
}

/**
 * The engine's declarations, emitted without checking: the engine is checked by its own gate,
 * under its own settings, and the editor's stricter ones would only report the engine's code.
 */
export function emitEngineTypes() {
  execFileSync(
    process.execPath,
    [
      resolve(ROOT, 'node_modules/typescript/bin/tsc'),
      ...['-p', resolve(ENGINE, 'tsconfig.json')],
      ...['--declaration', '--emitDeclarationOnly', '--noCheck'],
      ...['--outDir', ENGINE_TYPES, '--rootDir', resolve(ENGINE, 'packages')],
    ],
    { stdio: 'inherit' },
  )
}

export async function checkoutEngine(): Promise<string> {
  const local = process.env.TRILLION3D_ENGINE
  if (local) {
    await linkEngine(local)
    return `local checkout ${resolve(local)}`
  }
  await checkoutPinned()
  return pinnedEngine().commit
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`engine: ${await checkoutEngine()} in ${ENGINE}`)
  emitEngineTypes()
  console.log(`engine types → ${ENGINE_TYPES}`)
}
