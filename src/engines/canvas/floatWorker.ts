import type { FloatFile, FloatFormat, FloatImage, FloatPicture } from '@shared/domain/floatPicture'
import type { RgbaImage } from '@shared/domain/png'
import { doneOf, type FloatDone, type FloatJob } from './floatJobs'

/** What the worker answers a job: what it did, or why it could not. */
export type FloatAnswer = { id: number } & (FloatDone | { error: string })

/** The worker as this speaks to it — a `Worker`, or a test's double. */
export type FloatPort = {
  postMessage(message: { id: number } & FloatJob, transfer: Transferable[]): void
  onmessage: ((event: MessageEvent<FloatAnswer>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  onmessageerror: ((event: MessageEvent) => void) | null
  terminate(): void
}

/**
 * The float pictures' worker, started at its first job by `open`: each job numbered, handed over,
 * answered by its number. A worker that dies — its script not loaded, its memory gone — or an answer
 * that cannot be read refuses every job waiting on it, and the next job starts another: a save
 * never waits for an answer that will not come.
 */
export function floatWorker(open: () => Promise<FloatPort>) {
  let port: Promise<FloatPort> | null = null
  let asked = 0
  const waiting = new Map<
    number,
    { done: (answer: FloatAnswer) => void; fail: (error: Error) => void }
  >()

  const failAll = (why: string, dead: FloatPort) => {
    dead.terminate()
    port = null
    const failed = [...waiting.values()]
    waiting.clear()
    for (const { fail } of failed) fail(new Error(`The float pictures' worker stopped: ${why}`))
  }

  const started = async (): Promise<FloatPort> => {
    const made = await open()
    made.onmessage = ({ data }) => {
      waiting.get(data.id)?.done(data)
      waiting.delete(data.id)
    }
    made.onerror = event => failAll(event.message || 'it could not run', made)
    made.onmessageerror = () => failAll('an answer could not be read', made)
    return made
  }

  return async (job: FloatJob, transfer: Transferable[]): Promise<FloatDone> => {
    port ??= started().catch(error => {
      port = null
      throw error
    })
    const worker = await port
    const id = ++asked
    const answer = await new Promise<FloatAnswer>((done, fail) => {
      waiting.set(id, { done, fail })
      worker.postMessage({ id, ...job }, transfer)
    })
    if ('error' in answer) throw new Error(answer.error)
    return answer
  }
}

/** The window's float worker, its script asked for at its first job: a page that never opens a sky starts none. */
const shared = floatWorker(async () => {
  const { default: FloatWorker } = await import('./floatWorker.worker?worker')
  return new FloatWorker()
})

/** `job` done off the window's thread; here, where no worker runs (a test). */
const run = (job: FloatJob, transfer: Transferable[]): Promise<FloatDone> =>
  typeof Worker === 'undefined' ? Promise.resolve(doneOf(job).done) : shared(job, transfer)

/**
 * A float picture's file (`encodeFloatPicture`) written off the window's thread: even a sky of
 * 2048 × 1024, the largest, is 300 to 700 ms of compression in an `.exr` the page would freeze for.
 * Its light is handed over, not
 * copied — the caller's array is the worker's from then on.
 */
export async function encodeOffThread(
  format: FloatFormat,
  picture: FloatPicture,
): Promise<FloatFile> {
  const done = await run({ kind: 'encode', format, picture }, [picture.pixels.buffer])
  if (!('file' in done)) throw new Error('The float pictures’ worker answered no file')
  return done.file
}

/**
 * A float picture's file read off the window's thread: its light, premultiplied as the file holds
 * it — or, `into` bytes, as a page holding the picture in bytes shows it (`bytesOfLight`). The bytes
 * are handed over: a copy of them, when the caller keeps its own.
 */
export async function decodeOffThread(
  bytes: Uint8Array<ArrayBuffer>,
  into: 'floats',
): Promise<FloatImage>
export async function decodeOffThread(
  bytes: Uint8Array<ArrayBuffer>,
  into: 'bytes',
): Promise<RgbaImage>
export async function decodeOffThread(
  bytes: Uint8Array<ArrayBuffer>,
  into: 'floats' | 'bytes',
): Promise<FloatImage | RgbaImage> {
  const done = await run({ kind: 'decode', bytes, into }, [bytes.buffer])
  if ('light' in done) return done.light
  if ('image' in done) return done.image
  throw new Error('The float pictures’ worker answered no picture')
}
