import { z } from 'zod'
import { orElse } from '@shared/promises'
import { refusalOf, runQuietly, type ActionResult } from '@/core/actions/registry'
import { i18n } from '@/i18n/i18n'
import {
  bridgeLink,
  onBridgeEvent,
  onBridgeLink,
  type BridgeEvent,
  type BridgeLink,
} from '@/mcp/bridgeClient'
import { isInTrash } from '@/features/content/fileOps'
import { urlPath } from '@/features/export/layout'
import { COMPILE_PATH } from '@/mcp/protocol'
import {
  CompilerOptions,
  NATIVE_FOLDER,
  isInCompiledCache,
  placedModel,
  isKeptOriginal,
} from '@/model/compiledModel'
import { JsonValue } from '@/model/level'
import { isModelSource, MODEL_EXTENSIONS, safeFileName, sourceModelName } from '@/model/project'
import { folderFor } from '@/project/roleFolders'
import { writeLog } from '@/stores/editor'
import { webGpuRefusal } from '@/engine/webGpuRefusal'
import { DownloadFailed, fetchBytes } from '@/runtime/assetRead'
import { addActorIn, NewActor } from '@/features/level/actions'
import { stageReached } from '@/features/sequenceEditor/workingScene'
import { aimAtActors, aimAtLevel, landAimed, SCENE_DOCUMENT } from '@/stores/level'
import {
  aimAtProject,
  fileRevision,
  isOpenProject,
  onProjectChange,
  ProjectChanged,
  writableWhileOpen,
  type ProjectAim,
} from '@/stores/project'
import {
  basename,
  dirname,
  extname,
  joinPath,
  walkFiles,
  type FileSystem,
  normalizePath,
} from '@/vfs/types'
import {
  isFinal,
  jobById,
  logJob,
  patchJob,
  useCompileStore,
  type CompileJob,
} from './compileStore'
import type { BrowserCompilation, CompiledNodeList } from 'trillion3d'
import { compilerOnly, followEvents } from '@shared/compilerOutput'
import { inBatches, partition, withoutNulls } from '@shared/collections'
import { isPlainRecord, messageOf } from '@shared/guards'
import { onBeforeMove } from '@/project/fileOps'
import { isAtOrUnder } from '@shared/domain/folder'
import { settledWithin } from '@/helpers/settledWithin'
import { bridgeCompiler, pageBlock } from './compileAvailability'
import {
  readsGpu,
  routeCompile,
  type BridgeReason,
  type GpuQuestion,
  type Runner,
} from './compileRoute'
import { checkHlod, hlodForm, mergedMaterials } from './hlodModel'
import { BUILT_SETTINGS_FILE, BUILT_WORLD_FILE, worldSources, type WorldExtras } from './worldFile'
import { COMPILE_FILE, readModelSettings, updateModelSettings } from './modelSettings'
import { projectDefaults } from './options'
import {
  PAGE_RAM_MB,
  compileInPage,
  folderChanges,
  listInPage,
  pageFailure,
  pageLacked,
  pageOptions,
  type PageFailure,
} from './pageCompile'

/**
 * A model compile, from the editor's side. In the page by default: the source's files are read
 * from the project, the engine's compiler built for WebAssembly runs on them (`pageCompile.ts`),
 * and its folder is written into `<the models role's folder>/<Name>/` (`Models/` by default), where
 * the engine streams it (`/@project/...`) for a model actor. On the bridge when asked, or when the
 * page cannot (`compileRoute.ts`): the files go up, the native compiler runs on this machine, the
 * same folder comes back.
 */

/** Sources that carry everything they use: only the file itself goes up. */
const SELF_CONTAINED = new Set(['.glb', '.usdz', '.zip', '.unitypackage', '.blend', '.abc'])
const AT_ONCE = 6

/** What the job's log says when it runs on the bridge without being asked to. */
const ON_BRIDGE: Record<Exclude<BridgeReason, 'asked'>, string> = {
  noModule: 'compile.route.noModule',
  notIsolated: 'compile.route.notIsolated',
  noWaitAsync: 'compile.route.noWaitAsync',
  noGpu: 'compile.route.noGpu',
  memory: 'compile.route.memory',
  gpu: 'compile.route.gpu',
}

/** The files a source needs: itself, or its folder's when it may name files beside it. */
async function sourceFiles(
  fs: FileSystem,
  source: string,
): Promise<{ root: string; paths: string[] }> {
  const root = dirname(source)
  if (SELF_CONTAINED.has(extname(source))) return { root, paths: [source] }
  const paths = (await walkFiles(fs, root))
    .map(entry => entry.path)
    // Never another model's compiled cache, the trash, or another source of the folder.
    .filter(path => !isInCompiledCache(path) && !isInTrash(path))
    .filter(path => path === source || !isModelSource(path))
    // A model's own settings are the editor's: what the compiler gets of them is its options.
    .filter(path => basename(path) !== COMPILE_FILE)
    // The copy of its source too: it would count as a file the source names.
    .filter(path => !isKeptOriginal(path))
  return { root, paths }
}

/** `path` inside `root`, both read as project paths (an agent may write `/Models/…`). */
const relativeTo = (root: string, path: string) => {
  const clean = normalizePath(path)
  return root ? clean.slice(normalizePath(root).length + 1) : clean
}

const controllers = new Map<string, AbortController>()

/** The options a job is sent: those the model leaves out (null) dropped. The HLOD goes as it is
 *  written: the compiler reads the simple form itself. */
const sentOptions = (options: Record<string, JsonValue>): Record<string, JsonValue> =>
  withoutNulls(options)

type CompileRequest = {
  source: string
  options?: Record<string, unknown>
  /** The folder name under the models role's folder; the source's name by default. */
  name?: string
  /** The model's own folder, wherever it lies: what a rebuild writes into, over `name`. */
  target?: string
  place?: boolean
  /** Where it runs: the page, or the bridge's native compiler; the page by default, the bridge in
   *  its place when the page cannot (`compileRoute.ts`). */
  runner?: Runner
}

/**
 * The level a compile that places its model was asked in, by job: it lands there alone, when its
 * compile is done (`landAimed`).
 */
const placeAims = new Map<string, () => boolean>()

/** What a job says once the project it was asked in is no longer the open one. */
const projectChanged = (): string => i18n.t('compile.projectChanged')

/**
 * The files of the project a job was asked in, as the job reads and writes them: while that project
 * is the open one, opened again since or not, else refused in the job's words. Its folder written
 * into another project would replace and prune that project's model of the same name; and a job
 * stops when its project closes or another opens (`onProjectChange`, at the end).
 */
/** How long a move waits for the builds it cancelled to stop, milliseconds. */
const STOP_WAIT_MS = 30_000

const jobFiles = (project: ProjectAim): FileSystem => writableWhileOpen(project, projectChanged())

/**
 * The job's writes and removals, each looking at the signal first: a scene moved meanwhile
 * (`onBeforeMove`) waits for this job to stop, which it must before it writes a file more into the
 * folder that goes.
 */
function guardedFiles(project: ProjectAim, signal?: AbortSignal) {
  const out = jobFiles(project)
  return {
    async write(path: string, data: Uint8Array | string) {
      signal?.throwIfAborted()
      await out.write(path, data)
    },
    async remove(path: string) {
      signal?.throwIfAborted()
      await out.remove(path)
    },
  }
}

/** A job as it starts, in the page's queue: what a model's and a scene's builds share. */
const newJob = (
  source: string,
  target: string,
  project: ProjectAim,
  options: Record<string, JsonValue>,
): CompileJob => ({
  id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
  source,
  target,
  project,
  options,
  place: false,
  runner: 'page',
  asked: null,
  state: 'queued',
  phase: 'queued',
  ratio: 0,
  completed: null,
  total: null,
  log: [],
  error: null,
  manifest: null,
  files: 0,
  bytes: 0,
  triangles: null,
  compileMs: null,
  peakBytes: null,
  started: Date.now(),
  finished: null,
})

/** Starts a compile and returns at once; the job reports through the store. */
export async function startCompile(request: CompileRequest): Promise<CompileJob> {
  // Taken before the first await: a level or project opened during the reads is not the one asked.
  const aimed = aimAtActors(aimAtLevel(), [])
  const project = aimAtProject()
  const fs = jobFiles(project)
  const entry = await fs.stat(request.source)
  if (!entry || entry.kind !== 'file') throw new Error(`No file at ${request.source}`)
  if (!isModelSource(request.source))
    throw new Error(
      `${request.source} is not a model the compiler reads (${MODEL_EXTENSIONS.join(' ')})`,
    )

  // In the project asked, whatever opens during the reads: its models folder, its model's settings.
  const target = request.target
    ? normalizePath(request.target)
    : joinPath(
        await folderFor('models', fs),
        safeFileName(request.name ?? sourceModelName(request.source)),
      )
  // The model's own settings sit between the project's defaults and the job's own options.
  const settings = await readModelSettings(target, { fs })
  const options = {
    ...projectDefaults(),
    ...settings.options,
    ...CompilerOptions.parse(request.options ?? {}),
  }
  // Before the upload or the module's fetch: a hand-edited .compile.json or project default
  // reaches no other check.
  checkHlod(options.hlod)
  const hlod = hlodForm(options) !== 'none'
  const asked = request.runner ?? null
  const known: GpuQuestion = { asked, page: await pageBlock(), hlod }
  const route = routeCompile({ ...known, gpu: await pageBakes(known), bridge: bridgeCompiler() })
  if ('refused' in route) throw new Error(route.refused)
  // Closed or left during the reads: the job would only be stopped, its project gone.
  if (!isOpenProject(project)) throw new ProjectChanged(projectChanged())
  const link = bridgeLink()
  const onBridge = route.runner === 'bridge' && link
  const job: CompileJob = {
    ...newJob(request.source, target, project, options),
    place: request.place ?? false,
    runner: onBridge ? 'bridge' : 'page',
    asked,
    state: onBridge ? 'uploading' : 'queued',
    phase: onBridge ? 'upload' : 'queued',
  }
  useCompileStore.setState(state => ({ jobs: [job, ...state.jobs] }))
  if (job.place) placeAims.set(job.id, aimed)
  if (!onBridge) queueInPage(job)
  else {
    if ('reason' in route && route.reason !== 'asked')
      logJob(job.id, 'info', i18n.t(ON_BRIDGE[route.reason]))
    queueUpload(job, onBridge)
  }
  return job
}

/**
 * `CompileFacts.gpu`: whether the page can bake the job's HLODs, the engine saying whether it can
 * draw with WebGPU here. Asked only when the route reads it (`readsGpu`): the page's engine is none
 * of another job's business. An engine that does not load rejects the start with its own error: it
 * says nothing about WebGPU.
 */
const pageBakes = async (known: GpuQuestion): Promise<boolean> =>
  !readsGpu(known) || (await webGpuRefusal()) === null

/** A scene's build: its world file, the folder it is written to, and the job's options. */
type WorldRequest = {
  /** The scene it is built from, which the job is listed by. */
  scene: string
  /** The world file's text (`trillion3d-world-1`): every actor's source a project path. */
  world: string
  /** The scene's HLOD settings, as Details edits them: kept beside the build once it lands. */
  settings: string
  /** The graph each material of its meshes names: layered over the options' `materials`. */
  graphs?: Record<string, JsonValue>
  /** What the build is handed besides the project's files (`SceneWorld.meshes`); none for none. */
  extras?: WorldExtras
  target: string
  options: Record<string, JsonValue>
}

/**
 * Starts a scene's build — its models as one world (`.t3dworld`), one partition and one HLOD over
 * all of them — and returns at once, the job reporting through the store as a model's does. In
 * the page alone: the bridge's upload reads one source's folder, a world reads several.
 */
export async function startWorldCompile(request: WorldRequest): Promise<CompileJob> {
  const project = aimAtProject()
  const defaults = projectDefaults()
  const materials = mergedMaterials(defaults.materials, request.options.materials, request.graphs)
  const options: Record<string, JsonValue> = {
    ...defaults,
    ...request.options,
    ...(materials ? { materials } : {}),
  }
  checkHlod(options.hlod)
  const hlod = hlodForm(options) !== 'none'
  const known: GpuQuestion = { asked: 'page', page: await pageBlock(), hlod }
  const route = routeCompile({ ...known, gpu: await pageBakes(known), bridge: bridgeCompiler() })
  if ('refused' in route) throw new Error(route.refused)
  if (!isOpenProject(project)) throw new ProjectChanged(projectChanged())
  const job: CompileJob = {
    ...newJob(request.scene, normalizePath(request.target), project, options),
    world: request.world,
    worldSettings: request.settings,
    worldExtras: request.extras,
    asked: 'page',
  }
  useCompileStore.setState(state => ({ jobs: [job, ...state.jobs] }))
  queueInPage(job)
  return job
}

/**
 * Whether a bridge request failed because the bridge went: its link replaced, or the request
 * never answered — `fetch` rejects a network failure with a `TypeError`, which a download wraps as
 * a `DownloadFailed` with no status —: no fault of the model's, which an opening then tries again.
 * A bridge that answered and refused is the model's.
 */
const bridgeDropped = (error: unknown, link: BridgeLink): boolean =>
  bridgeLink() !== link ||
  error instanceof TypeError ||
  (error instanceof DownloadFailed && error.status === null)

/**
 * Uploads run one after another: a preparation starts a compile per model, and each upload holds
 * its source's files in memory.
 */
let uploadTurn: Promise<void> = Promise.resolve()

function queueUpload(job: CompileJob, link: BridgeLink) {
  const controller = new AbortController()
  controllers.set(job.id, controller)
  uploadTurn = uploadTurn
    .then(() => {
      // Stopped, or failed with the bridge, while it waited: nothing is read nor sent.
      const now = jobById(job.id)
      if (!now || isFinal(now)) return void controllers.delete(job.id)
      return upload(job, link, controller)
    })
    // One that throws before its own catch never holds back the uploads after it.
    .catch(error => finish(job.id, 'failed', messageOf(error)))
}

async function upload(job: CompileJob, link: BridgeLink, controller: AbortController) {
  const fs = jobFiles(job.project)
  try {
    const { root, paths } = await sourceFiles(fs, job.source)
    let sent = 0
    await inBatches(paths, AT_ONCE, async path => {
      const response = await fetch(
        `${link.http}${COMPILE_PATH}/${job.id}/source/${urlPath(relativeTo(root, path))}`,
        {
          method: 'PUT',
          headers: { authorization: `Bearer ${link.session}` },
          body: new Blob([(await fs.read(path)).slice().buffer]),
          signal: controller.signal,
        },
      )
      if (!response.ok)
        throw new Error(
          `The bridge refused ${path}: HTTP ${response.status} ${await response.text()}`,
        )
      sent++
      patchJob(job.id, { completed: sent, total: paths.length })
    })
    // Stopped as its last file went up: the bridge is not asked to compile it.
    controller.signal.throwIfAborted()
    logJob(job.id, 'info', i18n.t('compile.uploaded', { count: paths.length }))
    patchJob(job.id, { state: 'queued', phase: 'queued', completed: null, total: null })
    link.send({
      type: 'compile',
      jobId: job.id,
      source: relativeTo(root, job.source),
      options: sentOptions(job.options),
    })
  } catch (error) {
    const cancelled = controller.signal.aborted
    finish(
      job.id,
      cancelled ? 'cancelled' : 'failed',
      cancelled ? i18n.t('compile.cancelled') : messageOf(error),
      { interrupted: bridgeDropped(error, link) },
    )
    await release(link, job.id)
  } finally {
    controllers.delete(job.id)
  }
}

/**
 * The job ended: `error` in the person's words; `cause`, failed, in an agent's — the compiler's or
 * the editor's English, `error` itself unless said (a cancel's is its state).
 */
function finish(
  id: string,
  state: 'done' | 'failed' | 'cancelled',
  error: string | null,
  { interrupted = false, cause = error }: { interrupted?: boolean; cause?: string | null } = {},
) {
  const job = jobById(id)
  if (!job || isFinal(job)) return
  // Done, it is placed next (`landed`); otherwise nothing will be.
  if (state !== 'done') placeAims.delete(id)
  patchJob(id, {
    state,
    error,
    finished: Date.now(),
    ratio: state === 'done' ? 1 : job.ratio,
    ...(interrupted ? { interrupted } : {}),
    ...(state === 'failed' && cause ? { cause } : {}),
  })
  if (error) logJob(id, state === 'cancelled' ? 'info' : 'error', error)
  if (state === 'done')
    writeLog('info', 'compile', i18n.t('compile.done', { source: job.source, target: job.target }))
  else if (state === 'failed') writeLog('error', 'compile', `${job.source}: ${error ?? ''}`)
}

/**
 * A compiled folder's files written, its manifest once every other is in: whoever reads the
 * manifest once written — the scene's view, another tab — finds its model whole.
 */
async function writeManifestLast<T>(
  files: readonly T[],
  isManifest: (file: T) => boolean,
  write: (file: T) => Promise<void>,
): Promise<void> {
  const [manifests, rest] = partition(files, isManifest)
  await inBatches(rest, AT_ONCE, write)
  for (const file of manifests) await write(file)
}

/** Job `id` drawn as writing its compile's `total` files, none written yet. */
const startWriting = (
  id: string,
  compiled: Pick<CompileJob, 'total' | 'triangles' | 'compileMs'>,
): void => patchJob(id, { state: 'writing', phase: 'write', ratio: 1, completed: 0, ...compiled })

/** The compiled cache, into the project; the previous compile of that model replaced. */
async function download(id: string, event: Extract<BridgeEvent, { type: 'compileDone' }>) {
  const link = bridgeLink()
  const job = jobById(id)
  if (!link || !job) return
  const writes = await afterPacking(id, () => {
    // Failed while it waited — the bridge gone, its project left —: nothing comes down.
    const now = jobById(id)
    if (!now || isFinal(now)) return false
    startWriting(id, { total: event.files.length, triangles: event.triangles, compileMs: event.ms })
    return true
  })
  if (!writes) return void (await release(link, id))
  try {
    const out = jobFiles(job.project)
    const native = joinPath(job.target, NATIVE_FOLDER)
    const fresh = new Set(event.files.map(file => joinPath(job.target, file.path)))
    let written = 0
    const fetchInto = async (file: (typeof event.files)[number]) => {
      const bytes = await fetchBytes(
        `${link.http}${COMPILE_PATH}/${id}/output/${urlPath(file.path)}`,
        { headers: { authorization: `Bearer ${link.session}` } },
      )
      await out.write(joinPath(job.target, file.path), bytes)
      written++
      patchJob(id, { completed: written })
    }
    await writeManifestLast(event.files, file => file.path === event.manifest, fetchInto)
    // Then what an older compile wrote and this one did not: pages of another key, pruned
    // textures, which the manifest written over no longer names.
    if (await out.stat(native)) {
      const stale = (await walkFiles(out, native)).filter(file => !fresh.has(file.path))
      await inBatches(stale, AT_ONCE, file => out.remove(file.path))
    }
    const bytes = event.files.reduce((sum, file) => sum + file.size, 0)
    await landed(job, joinPath(job.target, event.manifest), event.files.length, bytes)
  } catch (error) {
    finish(id, 'failed', messageOf(error), { interrupted: bridgeDropped(error, link) })
  } finally {
    await release(link, id)
  }
}

/** The compiled folder is in its project: the job is done, the model remembers its source, and
 *  lands in the scene when asked. */
async function landed(
  job: CompileJob,
  manifest: string,
  files: number,
  bytes: number,
  signal?: AbortSignal,
) {
  // A scene's build keeps the world it compiled: what tells which actors changed since.
  if (job.world !== undefined) {
    const out = guardedFiles(job.project, signal)
    await out.write(joinPath(job.target, BUILT_WORLD_FILE), job.world)
    await out.write(joinPath(job.target, BUILT_SETTINGS_FILE), job.worldSettings ?? '{}')
  }
  signal?.throwIfAborted()
  // Landed, the build's generated glTFs are no one's: released with the job's other buffers.
  patchJob(job.id, { manifest, files, bytes, worldExtras: undefined })
  finish(job.id, 'done', null)
  // A model remembers its source; a scene's build has none of its own.
  if (job.world === undefined) await recordSource(job)
  if (job.place) await place(job, manifest)
}

/**
 * Page compiles run one at a time, as the bridge runs its own: each takes every core and up to
 * 3.5 GB, and two at once could end the tab, its work lost. A model's compile, and a source's
 * listing, go ahead of a scene's build still waiting — which may then run half an hour —, each in
 * the order asked; one under way runs to its end.
 */
const pageQueues: Record<'model' | 'world', (() => Promise<void>)[]> = { model: [], world: [] }
let pageBusy = false

/**
 * `task` in the page's turn, in the queue of `kind`: what it answers once its turn has come. One
 * that throws at once rejects as one that rejects, and the queue goes on.
 */
function inPageTurn<T>(kind: 'model' | 'world', task: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    pageQueues[kind].push(() => Promise.resolve().then(task).then(resolve, reject))
    void nextInPage()
  })
}

async function nextInPage(): Promise<void> {
  if (pageBusy) return
  const next = pageQueues.model.shift() ?? pageQueues.world.shift()
  if (!next) return
  pageBusy = true
  try {
    await next()
  } finally {
    pageBusy = false
    void nextInPage()
  }
}

/** The exports packing a game now. */
const packing = new Set<Promise<void>>()

/**
 * Held by an export from its last look at the compiles to the end of its build: a compile that
 * ends meanwhile — a model's or a scene's, packed or not — writes none of its files until it is let
 * go (`afterPacking`), so the game never packs half a model or half an HLOD. Answers the release.
 */
export function holdPacking(): () => void {
  let release: () => void = () => undefined
  const held = new Promise<void>(resolve => (release = () => resolve()))
  packing.add(held)
  return () => {
    packing.delete(held)
    release()
  }
}

/**
 * `then` — job `id` drawn as writing — once no export packs a game, the job parked meanwhile, its
 * compile over (`waitingToWrite`). The last look and `then` run with no await between: an export
 * that takes the hold just after finds the job writing, and waits for it.
 */
async function afterPacking<T>(id: string, then: () => T): Promise<T> {
  const parked = packing.size > 0
  if (parked) patchJob(id, { waitingToWrite: true })
  while (packing.size > 0) await Promise.all(packing)
  if (parked) patchJob(id, { waitingToWrite: false })
  return then()
}

function queueInPage(job: CompileJob) {
  const controller = new AbortController()
  controllers.set(job.id, controller)
  void inPageTurn(job.world === undefined ? 'model' : 'world', () =>
    compileJobInPage(job.id, controller),
  )
}

/** Every file under `folder`, by path from `base`: a model's previous folder, as a cache. */
async function readFolder(fs: FileSystem, folder: string, base: string) {
  const files = new Map<string, Uint8Array>()
  if ((await fs.stat(folder))?.kind !== 'folder') return files
  const paths = (await walkFiles(fs, folder)).map(entry => entry.path)
  await inBatches(
    paths,
    AT_ONCE,
    async path => void files.set(relativeTo(base, path), await fs.read(path)),
  )
  return files
}

/** The source and the files beside it that it may read, by path from its folder; `onRead` told
 *  how many are in. */
async function readSource(
  fs: FileSystem,
  source: string,
  onRead?: (done: number, total: number) => void,
) {
  const { root, paths } = await sourceFiles(fs, source)
  const files = new Map<string, Uint8Array>()
  await inBatches(paths, AT_ONCE, async path => {
    files.set(relativeTo(root, path), await fs.read(path))
    onRead?.(files.size, paths.length)
  })
  return { files, main: relativeTo(root, source) }
}

/** Where a scene's world file stands among the files its build is handed: at their top, every
 *  model's source under it at its project path. */
const WORLD_MAIN = 'scene.t3dworld'

/**
 * A scene's build's files: its world file, each model's source with the files beside it, the glTFs
 * the editor wrote for its meshes (`extras.files`, no file of the project) and the images its
 * graphs read.
 */
async function readWorld(
  fs: FileSystem,
  world: string,
  extras: WorldExtras | undefined,
  onRead: (done: number, total: number) => void,
) {
  const sources = worldSources(world).filter(source => !extras?.files.has(source))
  const listed = await Promise.all(sources.map(source => sourceFiles(fs, source)))
  const files = new Map<string, Uint8Array>([
    [WORLD_MAIN, new TextEncoder().encode(world)],
    ...(extras?.files ?? []),
  ])
  // The models' files and the images the graphs read, read together. An image the project lacks is
  // no fault of the build: the compiler refuses that graph, naming it, and bakes the material as
  // its glTF holds it. Each file asked is one step, found or not.
  const wanted = new Map<string, boolean>()
  for (const path of (extras?.project ?? []).map(normalizePath)) wanted.set(path, true)
  for (const { paths } of listed) for (const path of paths) wanted.set(normalizePath(path), false)
  let done = 0
  await inBatches([...wanted], AT_ONCE, async ([path, optional]) => {
    const bytes = optional ? await orElse(fs.read(path), null) : await fs.read(path)
    if (bytes) files.set(path, bytes)
    onRead(++done, wanted.size)
  })
  return { files, main: WORLD_MAIN }
}

/**
 * The conversion the last listing of a source left in its cache folder (an FBX, OBJ, USD or
 * `.blend` turned into glTF), until the page compile of that source takes it: that compile
 * converts nothing again, and writes the conversion into the model's folder, where the compiles
 * after it find it.
 */
let conversion: {
  project: ProjectAim
  source: string
  revision: number
  files: Map<string, Uint8Array>
} | null = null

const conversionOf = (project: ProjectAim, source: string): ReadonlyMap<string, Uint8Array> =>
  conversion?.project.id === project.id &&
  conversion.source === source &&
  conversion.revision === fileRevision(source)
    ? conversion.files
    : new Map()

/**
 * The nodes of `source` in `project`, as a compile with the job options `options` publishes them,
 * listed in the page in its turn (`inPageTurn`), with the model compiles: each run of the module
 * takes every core and up to 3.5 GB.
 */
export function listSourceNodes(
  project: ProjectAim,
  source: string,
  options: Record<string, JsonValue>,
): Promise<CompiledNodeList> {
  // Read when its turn comes, in its project alone: one left meanwhile refuses the read before the
  // module runs for nothing, in a listing's words — it writes nothing.
  const fs = writableWhileOpen(project, i18n.t('compile.listingProjectChanged'))
  return inPageTurn('model', async () => {
    const revision = fileRevision(source)
    const { files, main } = await readSource(fs, source)
    const run = { files, main, options: pageOptions(sentOptions(options)).options }
    const list = await listInPage({ ...run, cache: conversionOf(project, source) })
    const kept = [...list.files].filter(([path]) => !compilerOnly(path))
    // Tens of MB, kept for the open project alone (`onProjectChange`, at the end, drops them).
    if (isOpenProject(project)) conversion = { project, source, revision, files: new Map(kept) }
    return list
  })
}

/**
 * A page failure as both readers are told it: what kind it is, then the compiler's own id and
 * message, its cause and its action, which its catalogue gives in English.
 */
const failureParts = ({ kind, id, message, cause, action }: PageFailure) => ({
  kind,
  said: id ? `${id}: ${message}` : message,
  cause,
  action,
})

/** In the reader's words: its kind and the labels translated, the compiler's own parts as given. */
function failureText(failure: PageFailure, bridgeReady: boolean): string {
  const { kind, said, cause, action } = failureParts(failure)
  const hint =
    kind === 'memory' && !bridgeReady
      ? i18n.t('compile.page.memoryHint', { max: PAGE_RAM_MB })
      : null
  return [
    i18n.t(PAGE_FAILURES[kind]),
    said,
    cause && i18n.t('compile.page.cause', { cause }),
    action && i18n.t('compile.page.action', { action }),
    hint,
  ]
    .filter(part => part)
    .join(' — ')
}

/** In an agent's: the same in English, its kind kept — out of memory, the GPU. */
function failureCause(failure: PageFailure): string {
  const { kind, said, cause, action } = failureParts(failure)
  return [FAILURE_KINDS[kind], said, cause && `cause: ${cause}`, action && `action: ${action}`]
    .filter(part => part)
    .join(' — ')
}

/** Each kind of page failure, as an agent reads it. */
const FAILURE_KINDS: Record<PageFailure['kind'], string> = {
  cancelled: 'the compile was cancelled',
  memory: 'the page does not have enough memory to compile this model',
  gpu: 'the page’s GPU could not build this model’s HLODs',
  module: 'the page’s compiler could not be loaded',
  platform: 'this browser cannot compile in the page',
  options: 'a compile option is refused',
  source: 'the source file could not be read',
  other: 'the compile failed',
}

const PAGE_FAILURES: Record<PageFailure['kind'], string> = {
  cancelled: 'compile.cancelled',
  memory: 'compile.page.failed.memory',
  gpu: 'compile.page.failed.gpu',
  module: 'compile.page.failed.module',
  platform: 'compile.page.failed.platform',
  options: 'compile.page.failed.options',
  source: 'compile.page.failed.source',
  other: 'compile.page.failed.other',
}

async function compileJobInPage(id: string, controller: AbortController) {
  const { signal } = controller
  const job = jobById(id)
  // Cancelled while it waited its turn.
  if (!job || isFinal(job)) return void controllers.delete(id)
  const fs = jobFiles(job.project)
  try {
    patchJob(id, { state: 'reading', phase: 'read', completed: 0, total: null })
    const onRead = (done: number, total: number) => patchJob(id, { completed: done, total })
    const { files, main } =
      job.world === undefined
        ? await readSource(fs, job.source, onRead)
        : await readWorld(fs, job.world, job.worldExtras, onRead)
    const cache = await readFolder(fs, joinPath(job.target, NATIVE_FOLDER), job.target)
    const converted = conversionOf(job.project, job.source)
    if (converted.size) conversion = null
    // The folder's own files over a listing's conversion: what the compile is handed.
    const given = new Map([...converted, ...cache])
    logJob(id, 'info', i18n.t('compile.read', { count: files.size }))
    if (given.size) logJob(id, 'info', i18n.t('compile.cacheGiven', { count: given.size }))
    signal.throwIfAborted()
    const { options, lowered } = pageOptions(sentOptions(job.options))
    for (const name of lowered)
      logJob(id, 'info', i18n.t('compile.page.lowered', { name, value: options[name] }))
    patchJob(id, { state: 'compiling', phase: 'module', completed: null, total: null })
    const events = followEvents({
      progress: report => {
        const now = jobById(id)
        if (now && !isFinal(now))
          patchJob(id, { ...report, state: 'compiling', ratio: Math.max(now.ratio, report.ratio) })
      },
      log: (level, text) => logJob(id, level, text),
    })
    let result: BrowserCompilation
    try {
      result = await compileInPage({
        files,
        main,
        options,
        cache: given,
        signal,
        onEvent: events.onEvent,
      })
    } finally {
      patchJob(id, { peakBytes: events.end() })
    }
    await writeInPage(job, result, cache, signal)
  } catch (error) {
    const failure = pageFailure(error)
    if (signal.aborted || failure.kind === 'cancelled')
      return finish(id, 'cancelled', i18n.t('compile.cancelled'))
    const link = bridgeLink()
    const ready = link?.compiler.available === true
    const lacked = pageLacked(failure, job.options.ramBudgetMb)
    if (link && ready && job.asked === null && lacked) {
      logJob(id, 'warning', failureText(failure, ready))
      logJob(id, 'info', i18n.t(ON_BRIDGE[lacked]))
      controllers.delete(id)
      patchJob(id, { runner: 'bridge', state: 'uploading', phase: 'upload', ratio: 0 })
      return queueUpload(job, link)
    }
    // Not the compiler's (a file that would not read or write): its own words.
    finish(id, 'failed', failure.id ? failureText(failure, ready) : failure.message, {
      cause: failureCause(failure),
    })
  } finally {
    if (controllers.get(id) === controller) controllers.delete(id)
  }
}

/** The page's folder into the project, as the bridge's lands: what changed written, what is gone
 *  removed, the compiler's own files left out — none while a game is packed (`afterPacking`). */
async function writeInPage(
  job: CompileJob,
  result: BrowserCompilation,
  previous: ReadonlyMap<string, Uint8Array>,
  signal: AbortSignal,
) {
  // The pointer is where the module wrote it, in the cache folder it was handed (`/cache`).
  const manifest = result.pointer.replace(/^\/cache\//, '')
  if (!result.files.has(manifest)) throw new Error(`The compiler wrote no manifest (${manifest})`)
  const { write, remove } = folderChanges(result.files, previous)
  const out = guardedFiles(job.project, signal)
  const metrics = result.metrics
  const wallMs =
    isPlainRecord(metrics) && typeof metrics.wallMs === 'number' ? metrics.wallMs : null
  await afterPacking(job.id, () => {
    // Stopped as the compile ended, or while it waited: its folder is not written, nor the job
    // drawn as writing.
    signal.throwIfAborted()
    startWriting(job.id, {
      total: write.length,
      triangles: result.selectedTriangles,
      compileMs: wallMs === null ? null : Math.round(wallMs),
    })
  })
  let done = 0
  const writeOne = async ([path, bytes]: [string, Uint8Array]) => {
    await out.write(joinPath(job.target, path), bytes)
    patchJob(job.id, { completed: ++done })
  }
  await writeManifestLast(write, ([path]) => path === manifest, writeOne)
  // Then what the manifest no longer names goes.
  for (const path of remove) await out.remove(joinPath(job.target, path))
  const served = [...result.files].filter(([path]) => !compilerOnly(path))
  const bytes = served.reduce((sum, [, file]) => sum + file.length, 0)
  await landed(job, joinPath(job.target, manifest), served.length, bytes, signal)
}

/** The model remembers what it was compiled from, so Recompile finds it again: in its project,
 *  while that project is the open one, whose windows read the settings read here. */
async function recordSource(job: CompileJob) {
  const fs = jobFiles(job.project)
  try {
    const settings = await readModelSettings(job.target, { fs })
    if (settings.source !== job.source)
      await updateModelSettings(job.target, current => ({ ...current, source: job.source }), { fs })
  } catch (error) {
    logJob(job.id, 'warning', messageOf(error))
  }
}

/**
 * The compiled model added to the level it was asked in, named as a drop or `openEntry` names it;
 * a level opened or closed since, or a job cleared from the list meanwhile, takes nothing, and the
 * log says so (`landAimed`).
 */
async function place(job: CompileJob, manifest: string) {
  const aimed = placeAims.get(job.id)
  placeAims.delete(job.id)
  if (!aimed) return
  const stillAimed = () => aimed() && jobById(job.id) !== undefined
  const placed = placedModel(manifest)
  const result = await landAimed(stillAimed, basename(job.target), () =>
    stageReached() === null ? runQuietly('level.addActor', placed) : landBehindStage(placed),
  )
  if (result && !result.ok) logJob(job.id, 'warning', result.error)
}

/**
 * The compiled model `placed` added to the scene behind a Level Sequence's stage — whose view holds
 * the level's commands, a scene it does not show —, as `level.addActor` adds it and selects it,
 * refused as the action refuses what it cannot be made of. That scene is the document edited: a
 * stage's tab brings it forward (`showSceneDocument`), and the aim lands only while it holds one.
 */
function landBehindStage(placed: object): ActionResult {
  const input = NewActor.safeParse(placed)
  if (!input.success) return { ok: false, error: z.prettifyError(input.error) }
  try {
    return { ok: true, data: { id: addActorIn(SCENE_DOCUMENT, input.data).id } }
  } catch (error) {
    return refusalOf(error)
  }
}

async function release(link: BridgeLink, id: string) {
  try {
    await fetch(`${link.http}${COMPILE_PATH}/${id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${link.session}` },
    })
  } catch (error) {
    // The bridge drops a page's jobs itself when it goes, and old ones after an hour.
    console.warn('[compile] the bridge kept a finished job', error)
  }
}

/** A page job, or a bridge job still uploading, stops on its signal; a bridge job on its line. */
function halt(id: string): void {
  const running = controllers.get(id)
  if (running) running.abort()
  else bridgeLink()?.send({ type: 'compileCancel', jobId: id })
}

export function cancelCompile(id: string): CompileJob {
  const job = jobById(id)
  if (!job) throw new Error(`No compile job ${id} (compile.jobs lists them)`)
  if (isFinal(job)) return job
  halt(id)
  logJob(id, 'info', i18n.t('compile.cancelling'))
  // A job waiting its turn has nothing to stop, its turn will find it finished; an upload under way
  // is aborted (`halt`), its own end then finding it finished too.
  if ((job.runner === 'page' && job.state === 'queued') || job.state === 'uploading')
    finish(id, 'cancelled', i18n.t('compile.cancelled'))
  return jobById(id) ?? job
}

/**
 * The job again, as a new one, in the project it was asked in alone: its options are that
 * project's defaults and model settings, which would override another project's own.
 */
export function retryCompile(id: string): Promise<CompileJob> {
  const job = jobById(id)
  if (!job) throw new Error(`No compile job ${id} (compile.jobs lists them)`)
  if (!isOpenProject(job.project))
    throw new Error(
      `Compile job ${id} was asked in another project: open that project again to retry it`,
    )
  // A build stopped by a move of its scene or its folder would write the old place again; and a
  // done one has released the glTFs it placed: the scene is built again (level.buildHlod).
  if (job.world !== undefined && job.moved)
    throw new Error(
      `Compile job ${id} was stopped because its scene or its HLOD folder was moved or trashed: build the scene's HLOD again (level.buildHlod)`,
    )
  if (job.world !== undefined && job.state === 'done')
    throw new Error(
      `Compile job ${id} is done and has released what it built from: build the scene's HLOD again (level.buildHlod)`,
    )
  if (job.world !== undefined)
    return startWorldCompile({
      scene: job.source,
      world: job.world,
      settings: job.worldSettings ?? '{}',
      extras: job.worldExtras,
      target: job.target,
      options: job.options,
    })
  return startCompile({
    source: job.source,
    options: job.options,
    target: job.target,
    place: job.place,
    runner: job.asked ?? undefined,
  })
}

/**
 * Resolves once the job is finished — given `ms`, after that long with the job as it stands, else
 * however long it takes. Rejects for one never listed, and for one that leaves the list unfinished,
 * which only a clear of every job would do (`clearFinishedJobs` keeps those running): what it was
 * last seen as would read as still running.
 */
export function waitForJob(id: string, ms?: number): Promise<CompileJob> {
  if (!jobById(id))
    return Promise.reject(new Error(`No compile job ${id} (compile.jobs lists them)`))
  /** The job as it stands, thrown once it leaves the list. */
  const listed = (): CompileJob => {
    const job = jobById(id)
    if (!job)
      throw new Error(
        `Compile job ${id} left the list before it finished: compile.jobs no longer lists it`,
      )
    return job
  }
  return settledWithin(
    ms ?? null,
    listener => useCompileStore.subscribe(listener),
    () => {
      const job = listed()
      return isFinal(job) ? job : undefined
    },
    listed,
  )
}

function onEvent(event: BridgeEvent) {
  const job = jobById(event.jobId)
  if (!job || isFinal(job)) return
  switch (event.type) {
    case 'compileProgress':
      patchJob(job.id, {
        state: event.phase === 'queued' ? 'queued' : 'compiling',
        phase: event.phase,
        ratio: Math.max(job.ratio, event.ratio),
        completed: event.completed,
        total: event.total,
      })
      return
    case 'compileLog':
      logJob(job.id, event.level, event.text)
      return
    case 'compileDone':
      void download(job.id, event)
      return
    case 'compileFailed':
      finish(job.id, event.cancelled ? 'cancelled' : 'failed', event.error)
      return
  }
}

// From the module's first import on: a job only exists once this module runs, fetched with the
// first compile rather than at start-up.
onBridgeEvent(onEvent)
// A scene moved, renamed or trashed: the build running for it would write the old folder at
// landing, which a new scene of the old name would inherit.
onBeforeMove(async changes => {
  const moved = (path: string) =>
    changes.some(change => change.to !== change.from && isAtOrUnder(path, change.from))
  // The scene going, or the folder its build is written to (the move of `Main_HLOD` itself).
  const running = useCompileStore
    .getState()
    .jobs.filter(
      job => job.world !== undefined && !isFinal(job) && (moved(job.source) || moved(job.target)),
    )
  for (const job of running) {
    patchJob(job.id, { moved: true })
    cancelCompile(job.id)
  }
  // The move waits for each to stop (a bound for one that does not): none writes into the folder
  // that goes. A job cleared from the list meanwhile is stopped too.
  await Promise.all(running.map(job => orElse(waitForJob(job.id, STOP_WAIT_MS), undefined)))
})
// Another project, or none: what was kept or run for the one left goes. A bridge compile would run
// minutes for nothing, and a page compile falling back to the bridge would upload a project no
// longer open; what is already on its way down meets `jobFiles`. The same project opened again
// keeps its jobs: they read and write through its new opening.
onProjectChange(() => {
  conversion = null
  for (const job of useCompileStore.getState().jobs) {
    if (isFinal(job) || isOpenProject(job.project)) continue
    finish(job.id, 'failed', projectChanged(), {
      interrupted: true,
      cause: 'the project was closed or changed during the compile: nothing more was written',
    })
    halt(job.id)
  }
})
onBridgeLink(link => {
  if (link) return
  // The bridge went away: it cancelled this page's jobs as it went.
  for (const job of useCompileStore.getState().jobs)
    if (job.runner === 'bridge' && !isFinal(job) && job.state !== 'writing')
      finish(job.id, 'failed', i18n.t('compile.bridgeLost'), {
        interrupted: true,
        cause: 'the MCP bridge stopped during the compile',
      })
})
