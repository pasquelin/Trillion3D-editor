import { messageOf } from '@shared/guards'
import { doneOf, type FloatJob } from './floatJobs'
import type { FloatAnswer } from './floatWorker'

/**
 * A float picture's file written, or read, off the window's thread (`floatWorker.ts`). Wiring
 * only: the work is `doneOf`'s, tested where it lives.
 */
self.onmessage = ({ data: { id, ...job } }: MessageEvent<{ id: number } & FloatJob>): void => {
  let answer: FloatAnswer
  let transfer: ArrayBuffer[] = []
  try {
    const done = doneOf(job)
    answer = { id, ...done.done }
    transfer = done.transfer
  } catch (error) {
    answer = { id, error: messageOf(error) }
  }
  // Through the options object rather than the bare array: `self` is typed as a window here, and
  // only this overload is shared by both global scopes.
  self.postMessage(answer, { transfer })
}
