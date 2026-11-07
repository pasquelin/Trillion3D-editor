import { spawn, type ChildProcess } from 'node:child_process'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { createInterface } from 'node:readline'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { BridgeMessage, CompiledFile, CompilerInfo } from '../src/mcp/protocol.ts'
import { compilerOnly, describeEvent, followEvents } from '../src/shared/compilerOutput.ts'
import { isPlainRecord } from '../src/shared/guards.ts'

/**
 * The native model compiler (`trillion3d-compiler`, docs/COMPILER.md of the engine), run for the
 * editor: the page uploads a model's files, the compiler turns them into the engine's streamed
 * cache, the page downloads that cache into its project. One job at a time (each takes every
 * core); batch mode (`--jobs FILE`) so every option is a JSON field and stdin stays free for cancel.
 */

type Fields = Record<string, unknown>

type CompilerDeps = {
  executable: string | null
  log(line: string): void
  /** To the editor page that owns the jobs. */
  emit(message: BridgeMessage): void
}

type JobState = 'receiving' | 'queued' | 'running' | 'finished'

type Job = {
  id: string
  dir: string
  state: JobState
  child: ChildProcess | null
  cancelled: boolean
  finishedAt: number
}

const JOB_ID = /^[A-Za-z0-9_-]{1,64}$/
/** Fields the bridge sets itself: where the files are, and how the browser reaches them. */
const OWN_FIELDS = new Set(['source', 'cache', 'resourceBaseUrl'])
const CANCEL_GRACE_MS = 8000
const KEEP_FINISHED_MS = 60 * 60_000

/** The executable: the engine's own variable, then the engine checkout's build. */
export function findCompiler(env: NodeJS.ProcessEnv, repository: string | null): string | null {
  const name = process.platform === 'win32' ? 'trillion3d-compiler.exe' : 'trillion3d-compiler'
  const built = (root: string) => join(root, 'packages/asset-compiler-rust/target/release', name)
  const candidates = [
    env.TRILLION3D_COMPILER_BIN,
    repository ? built(repository) : undefined,
    built(resolve(import.meta.dirname, '../.engine')),
  ]
  return candidates.find(path => path && existsSync(path)) ?? null
}

/** A relative path the page sent, as a path inside `root`; null when it would leave it. */
export function insidePath(root: string, path: string): string | null {
  const parts = path.split('/')
  if (
    !parts.length ||
    parts.some(part => !part || part === '.' || part === '..' || /[\\:\0]/.test(part))
  )
    return null
  const full = resolve(root, ...parts)
  return full.startsWith(`${resolve(root)}${sep}`) ? full : null
}

export async function listFiles(root: string): Promise<CompiledFile[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true })
  const files: CompiledFile[] = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const path = relative(root, join(entry.parentPath, entry.name)).split(sep).join('/')
    if (compilerOnly(path)) continue
    files.push({ path, size: (await stat(join(root, path))).size })
  }
  return files.sort((a, b) => a.path.localeCompare(b.path))
}

export type Compiler = ReturnType<typeof createCompiler>

export function createCompiler(deps: CompilerDeps) {
  const { log, emit } = deps
  const jobs = new Map<string, Job>()
  const queue: string[] = []
  let running: Job | null = null
  // One promise, not one folder per caller: a job's first files arrive six at a time.
  let root: Promise<string> | null = null
  let info: CompilerInfo = deps.executable
    ? { available: false, version: null, reason: 'The compiler has not answered yet' }
    : {
        available: false,
        version: null,
        reason:
          'No trillion3d-compiler found: build it in the Trillion3D checkout (pnpm run build:native) or set TRILLION3D_COMPILER_BIN',
      }

  async function probe(): Promise<CompilerInfo> {
    const executable = deps.executable
    if (!executable) return info
    const output = await new Promise<string>(resolvePromise => {
      const child = spawn(executable, ['--version'], { stdio: ['ignore', 'pipe', 'ignore'] })
      let text = ''
      child.stdout.on('data', chunk => (text += String(chunk)))
      child.once('error', error => resolvePromise(`error:${error.message}`))
      child.once('close', () => resolvePromise(text))
    })
    try {
      const parsed: unknown = JSON.parse(output)
      const version =
        isPlainRecord(parsed) && typeof parsed.compilerVersion === 'string'
          ? parsed.compilerVersion
          : '?'
      info = { available: true, version, reason: null }
      log(`model compiler ${version}: ${executable}`)
    } catch {
      info = {
        available: false,
        version: null,
        reason: `${executable} --version did not answer JSON: ${output.slice(0, 200)}`,
      }
      log(info.reason ?? '')
    }
    return info
  }

  function workspace(): Promise<string> {
    root ??= mkdtemp(join(tmpdir(), 't3d-compile-'))
    return root
  }

  async function jobOf(jobId: string): Promise<Job> {
    if (!JOB_ID.test(jobId)) throw new Error(`Invalid job id ${jobId}`)
    const dir = join(await workspace(), jobId)
    // Read after the await: a request that arrived meanwhile may have made the job already.
    const known = jobs.get(jobId)
    if (known) return known
    const job: Job = {
      id: jobId,
      dir,
      state: 'receiving',
      child: null,
      cancelled: false,
      finishedAt: 0,
    }
    jobs.set(jobId, job)
    return job
  }

  async function receive(jobId: string, path: string, body: Readable): Promise<void> {
    const job = await jobOf(jobId)
    if (job.state !== 'receiving') throw new Error(`Job ${jobId} has started already`)
    const target = insidePath(join(job.dir, 'source'), path)
    if (!target) throw new Error(`Refused the path ${path}`)
    await mkdir(dirname(target), { recursive: true })
    await pipeline(body, createWriteStream(target))
  }

  const failed = (job: Job, error: string) => {
    job.state = 'finished'
    job.finishedAt = Date.now()
    emit({ type: 'compileFailed', jobId: job.id, error, cancelled: job.cancelled })
  }

  async function start(jobId: string, source: string, options: Fields): Promise<void> {
    const job = jobs.get(jobId)
    if (!job || job.state !== 'receiving')
      return emit({
        type: 'compileFailed',
        jobId,
        error: 'No files were uploaded for this job',
        cancelled: false,
      })
    if (!info.available || !deps.executable)
      return failed(job, info.reason ?? 'The model compiler is not available')
    const sourcePath = insidePath(join(job.dir, 'source'), source)
    if (!sourcePath || !existsSync(sourcePath)) return failed(job, `${source} was not uploaded`)
    const fields: Fields = {}
    for (const [key, value] of Object.entries(options))
      if (!OWN_FIELDS.has(key) && value !== null && value !== undefined) fields[key] = value
    const batch: Fields = {
      workers: 1,
      jobs: [
        {
          id: job.id,
          ...fields,
          source: sourcePath,
          cache: join(job.dir, 'cache'),
          resourceBaseUrl: './',
        },
      ],
    }
    // A job may not ask more than the batch holds: the batch gets the job's own budget.
    if (typeof fields.ramBudgetMb === 'number') batch.ramBudgetMb = fields.ramBudgetMb
    await writeFile(join(job.dir, 'jobs.json'), JSON.stringify(batch, null, 2))
    job.state = 'queued'
    queue.push(job.id)
    emit({
      type: 'compileProgress',
      jobId: job.id,
      phase: 'queued',
      ratio: 0,
      completed: null,
      total: null,
    })
    void pump()
  }

  async function pump() {
    if (running) return
    const next = queue.shift()
    const job = next ? jobs.get(next) : undefined
    if (!job) return
    running = job
    try {
      await run(job)
    } catch (error) {
      failed(job, `The compiler could not run: ${String(error)}`)
    } finally {
      running = null
      void pump()
    }
  }

  async function run(job: Job) {
    const executable = deps.executable
    if (!executable) return failed(job, 'The model compiler is not available')
    job.state = 'running'
    log(`compiling ${job.id}`)
    const child = spawn(executable, ['--jobs', join(job.dir, 'jobs.json')], {
      cwd: job.dir,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    job.child = child
    let stdout = ''
    let lastError: string | null = null
    const events = followEvents({
      progress: report => emit({ type: 'compileProgress', jobId: job.id, ...report }),
      log: (level, text) => emit({ type: 'compileLog', jobId: job.id, level, text }),
    })
    child.stdout.on('data', chunk => (stdout += String(chunk)))
    child.stdin.on('error', error => log(`compiler stdin: ${error.message}`))

    const lines = createInterface({ input: child.stderr })
    lines.on('line', line => {
      let event: unknown
      try {
        event = JSON.parse(line)
      } catch {
        // The compiler writes events only; a stray line is shown as it is.
        return emit({ type: 'compileLog', jobId: job.id, level: 'info', text: line })
      }
      if (!isPlainRecord(event)) return
      if (event.event === 'error' || event.event === 'cancelled') lastError = describeEvent(event)
      events.onEvent(event)
    })

    const code = await new Promise<number | null>(resolvePromise => {
      child.once('error', error => {
        lastError = error.message
        resolvePromise(null)
      })
      child.once('close', exit => resolvePromise(exit))
    })
    job.child = null
    events.end()

    const pointer = pointerOf(stdout, job.id)
    if (job.cancelled) return failed(job, 'Cancelled')
    if (code !== 0 || !pointer)
      return failed(job, lastError ?? errorOf(stdout) ?? `The compiler stopped (exit ${code})`)
    const cache = join(job.dir, 'cache')
    const manifest =
      typeof pointer.pointer === 'string'
        ? relative(cache, pointer.pointer).split(sep).join('/')
        : ''
    const files = await listFiles(cache)
    if (!files.some(file => file.path === manifest))
      return failed(job, 'The compiler wrote no manifest')
    job.state = 'finished'
    job.finishedAt = Date.now()
    const metrics = isPlainRecord(pointer.metrics) ? pointer.metrics : {}
    log(`compiled ${job.id}: ${files.length} files`)
    emit({
      type: 'compileDone',
      jobId: job.id,
      files,
      manifest,
      triangles: typeof pointer.selectedTriangles === 'number' ? pointer.selectedTriangles : null,
      ms: typeof metrics.wallMs === 'number' ? Math.round(metrics.wallMs) : null,
    })
  }

  function cancel(jobId: string) {
    const job = jobs.get(jobId)
    if (!job || job.state === 'finished') return
    job.cancelled = true
    const waiting = queue.indexOf(jobId)
    if (waiting >= 0) {
      queue.splice(waiting, 1)
      return failed(job, 'Cancelled')
    }
    if (job.state === 'receiving') return failed(job, 'Cancelled')
    const child = job.child
    if (!child) return
    child.stdin?.write(`${JSON.stringify({ cancel: '*' })}\n`)
    // Killing is safe too: the compiler renames every file it writes into place.
    setTimeout(() => {
      if (job.child === child) child.kill()
    }, CANCEL_GRACE_MS).unref()
  }

  /** A compiled file of a finished job, as an absolute path; null when there is none. */
  function output(jobId: string, path: string): { path: string; stream(): Readable } | null {
    const job = jobs.get(jobId)
    if (!job || job.state !== 'finished') return null
    const full = insidePath(join(job.dir, 'cache'), path)
    if (!full || !existsSync(full)) return null
    return { path: full, stream: () => createReadStream(full) }
  }

  async function remove(jobId: string) {
    const job = jobs.get(jobId)
    if (!job) return
    cancel(jobId)
    jobs.delete(jobId)
    await rm(job.dir, { recursive: true, force: true })
  }

  /** The page that owned the jobs went away: nobody is left to receive them. */
  async function dropAll() {
    for (const id of [...jobs.keys()]) await remove(id)
  }

  const sweeper = setInterval(() => {
    for (const job of jobs.values())
      if (job.state === 'finished' && Date.now() - job.finishedAt > KEEP_FINISHED_MS)
        void remove(job.id)
  }, 60_000)
  sweeper.unref()

  return {
    probe,
    info: () => info,
    receive,
    start,
    cancel,
    output,
    remove,
    dropAll,
    async close() {
      clearInterval(sweeper)
      await dropAll()
      if (root) await rm(await root, { recursive: true, force: true })
    },
  }
}

/** The one job's pointer from the batch summary on stdout. */
function pointerOf(stdout: string, jobId: string): Fields | null {
  try {
    const summary: unknown = JSON.parse(stdout)
    if (!isPlainRecord(summary) || !Array.isArray(summary.jobs)) return null
    const entry = summary.jobs.find(job => isPlainRecord(job) && job.job === jobId)
    return isPlainRecord(entry) && isPlainRecord(entry.pointer) ? entry.pointer : null
  } catch {
    // Nothing or half a summary: the job did not finish.
    return null
  }
}

function errorOf(stdout: string): string | null {
  try {
    const summary: unknown = JSON.parse(stdout)
    if (!isPlainRecord(summary)) return null
    const job = Array.isArray(summary.jobs) ? summary.jobs.find(isPlainRecord) : null
    const error = job && isPlainRecord(job.error) ? job.error : summary
    return typeof error.message === 'string' ? describeEvent(error) : null
  } catch {
    // stdout was not the summary: the events said why already.
    return null
  }
}
