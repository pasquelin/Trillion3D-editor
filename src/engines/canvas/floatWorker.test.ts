import { describe, expect, it, vi } from 'vitest'
import {
  decodeFloatPicture,
  encodeFloatPicture,
  type FloatPicture,
} from '@shared/domain/floatPicture'
import { encodeRgbe } from '@shared/domain/rgbe'
import { bytesOfLight, doneOf, type FloatJob } from './floatJobs'
import { encodeOffThread, floatWorker, type FloatAnswer, type FloatPort } from './floatWorker'

/**
 * A float picture's file written, or read, off the page's thread: the worker's wiring, how a worker
 * that dies lets its jobs go, and the work done here where no worker runs. The writing and the
 * reading are `encodeFloatPicture`'s and `decodeFloatPicture`'s, tested where they live.
 */

const SKY = { width: 2, height: 1, pixels: Float32Array.of(4096, 2, 1, 1, 0.5, 0.25, 0, 1) }

/** A worker double: what it was sent, and a hand to answer or fail it with. */
function port() {
  const sent: ({ id: number } & FloatJob)[] = []
  const double: FloatPort & { sent: typeof sent; terminated: boolean } = {
    sent,
    terminated: false,
    postMessage: message => void sent.push(message),
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    terminate: () => void (double.terminated = true),
  }
  return double
}

const encoding = (): FloatJob => ({
  kind: 'encode',
  format: 'rgbe',
  picture: { ...SKY, pixels: Float32Array.from(SKY.pixels), depth: 'float' },
})

describe('a float picture written or read off the page’s thread', () => {
  it('is written here where no worker runs, as the worker would write it', async () => {
    const picture: FloatPicture = { ...SKY, pixels: Float32Array.from(SKY.pixels), depth: 'float' }
    const written = await encodeOffThread('exr', picture)

    expect(written).toEqual(
      encodeFloatPicture('exr', { ...picture, pixels: Float32Array.from(SKY.pixels) }),
    )
  })

  it('is answered by the worker by its number', async () => {
    const one = port()
    const run = floatWorker(async () => one)

    const done = run(encoding(), [])
    await vi.waitFor(() => expect(one.sent).toHaveLength(1))
    const answer: FloatAnswer = {
      id: one.sent[0]?.id ?? 0,
      file: { bytes: new Uint8Array(1), transparent: false },
    }
    one.onmessage?.(new MessageEvent('message', { data: answer }))

    expect(await done).toMatchObject({ file: { bytes: new Uint8Array(1), transparent: false } })
  })

  // A save waiting forever on a worker gone: every job waiting is let go, and the next starts one.
  it('lets every job go when its worker dies, and starts another for the next', async () => {
    const workers = [port(), port()]
    const open = vi.fn(async () => workers[open.mock.calls.length - 1] ?? port())
    const run = floatWorker(open)

    const first = run(encoding(), [])
    const second = run(encoding(), [])
    await vi.waitFor(() => expect(workers[0]?.sent).toHaveLength(2))
    // `as`: Node 22, the CI's, has no ErrorEvent, and the pool reads only its message.
    workers[0]?.onerror?.(
      Object.assign(new Event('error'), { message: 'out of memory' }) as ErrorEvent,
    )

    await expect(first).rejects.toThrow(/out of memory/)
    await expect(second).rejects.toThrow(/out of memory/)
    expect(workers[0]?.terminated).toBe(true)
    const third = run(encoding(), [])
    await vi.waitFor(() => expect(workers[1]?.sent).toHaveLength(1))
    workers[1]?.onmessageerror?.(new MessageEvent('messageerror'))
    await expect(third).rejects.toThrow(/could not be read/)
    expect(open).toHaveBeenCalledTimes(2)
  })

  it('reads a file into bytes of sRGB for a page that holds it in bytes, cut at 1', () => {
    const file = encodeRgbe(Float32Array.of(3, 1, 0.21586, 1), 1, 1)
    const { done } = doneOf({ kind: 'decode', bytes: file, into: 'bytes' })

    expect('image' in done && [...done.image.pixels]).toEqual([
      ...bytesOfLight(decodeFloatPicture(file)).pixels,
    ])
    expect('image' in done && done.image.pixels[0]).toBe(255)
  })

  it('is answered by the worker’s wiring, its result handed over, or why it could not be', async () => {
    const posted: { answer: FloatAnswer; transfer: Transferable[] }[] = []
    const worker: { onmessage?: (event: { data: { id: number } & FloatJob }) => void } = {}
    vi.stubGlobal('self', {
      postMessage: (answer: FloatAnswer, { transfer }: { transfer: Transferable[] }) =>
        posted.push({ answer, transfer }),
      set onmessage(listen: (event: { data: { id: number } & FloatJob }) => void) {
        worker.onmessage = listen
      },
    })
    await import('./floatWorker.worker')

    worker.onmessage?.({ data: { id: 7, ...encoding() } })
    worker.onmessage?.({
      data: { id: 8, kind: 'decode', bytes: new Uint8Array(4), into: 'floats' },
    })

    const [done, failed] = posted
    if (!done || !('file' in done.answer)) throw new Error('no file')
    expect(done.answer.id).toBe(7)
    expect(done.transfer).toEqual([done.answer.file.bytes.buffer])
    expect(decodeFloatPicture(done.answer.file.bytes).pixels[0]).toBeCloseTo(4096, -1)
    expect(failed?.answer).toMatchObject({ id: 8, error: expect.any(String) })
    vi.unstubAllGlobals()
  })
})
