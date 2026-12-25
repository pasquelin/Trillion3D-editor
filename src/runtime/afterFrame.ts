import type { World } from 'trillion3d'
import { cachedOn } from '@/engines/core/cachedOn'
import { runEach } from '@shared/collections'

/**
 * What waits on a world's next drawn frame before it goes — what an object that left read or wore
 * for itself (a light's files, a mesh's own material, a material file's build), an actor a script
 * destroyed —: per world, since the world that drew it is the one whose frames may still sample it.
 */

/** Something let go once no frame of its world may draw it. */
export type Held = { dispose(): void }

/** The world what is let go waits on: drawn once more without it before it goes. */
export type FrameWorld = Pick<World, 'onFrame' | 'invalidate'> & Partial<Pick<World, 'physics'>>

/** A frame's verdict (`FrameMetrics.frameVerdict`), which the engine does not export by name. */
type Verdict = NonNullable<
  Parameters<Parameters<FrameWorld['onFrame']>[0]>[0]['metrics']['frameVerdict']
>

/** The verdicts of a frame that waits on the device (`heldOnAnswer` on a compile, `targetsAwaited`):
 *  the engine may still draw what it was handed once the answer comes. Any other frame — a drawn
 *  one, or a `still` one, which draws nothing new — samples nothing of what was dropped. */
const WAITING: ReadonlySet<Verdict> = new Set<Verdict>(['heldOnAnswer', 'targetsAwaited'])

/**
 * What waits is let go at the latest this long after it was handed over, whatever the frames say:
 * a hidden page sends none, and a stream of held ones must not pile textures up either.
 */
const FREE_AFTER_MS = 1000

/** What one hand-over let go, and when it goes whatever the frames say. */
type Batch = { held: readonly Held[]; due: number }

/** What waits on one world's next drawn frame, and what lets it go then. */
type Waiting = {
  /** In the order they were handed over, so each falls due after the one before. */
  batches: Batch[]
  /** Its hook on the world's frames, while something waits. */
  off: (() => void) | null
  /** Its timer, set for the first batch's due time, while something waits. */
  timer: ReturnType<typeof setTimeout> | null
  /** The world was disposed (`freeWithWorld`): nothing waits on it any more. */
  disposed: boolean
}
const worlds = new WeakMap<FrameWorld, Waiting>()

const waitingOn = (world: FrameWorld): Waiting =>
  cachedOn(worlds, world, () => ({ batches: [], off: null, timer: null, disposed: false }))

/** Every one let go now, though one refuses: the first refusal is thrown once all went. */
export const disposeAll = (held: Iterable<Held>): void => runEach(held, one => one.dispose())

/**
 * `held` let go after `world`'s next frame that drew an image, which may still sample it (asked
 * for, as a view drawing on demand would not come), or a second after it was handed over at the
 * latest, or at once without a world or on a disposed one.
 */
export function freeAfterFrame(held: readonly Held[], world?: FrameWorld): void {
  if (held.length === 0) return
  const waiting = world && waitingOn(world)
  if (!world || !waiting || waiting.disposed) return disposeAll(held)
  // A copy: the caller's list is its own to change.
  waiting.batches.push({ held: [...held], due: performance.now() + FREE_AFTER_MS })
  waiting.off ??= world.onFrame(frame => {
    // The engine keeps drawing what it was handed while the device owes it an answer.
    const verdict = frame.metrics?.frameVerdict
    if (verdict && WAITING.has(verdict)) return
    freeWaiting(waiting)
  })
  waiting.timer ??= setTimeout(() => freeDue(waiting), FREE_AFTER_MS)
  world.invalidate()
}

/** The batches whose second passed let go, the timer set again for the next one's. */
function freeDue(waiting: Waiting): void {
  waiting.timer = null
  const now = performance.now()
  const later = waiting.batches.findIndex(batch => batch.due > now)
  const due = waiting.batches.splice(0, later === -1 ? waiting.batches.length : later)
  const next = waiting.batches[0]
  if (next) waiting.timer = setTimeout(() => freeDue(waiting), next.due - now)
  else {
    waiting.off?.()
    waiting.off = null
  }
  disposeAll(due.flatMap(batch => batch.held))
}

/** Everything that waits let go, taken out of its list first: once, though one refuses. */
function freeWaiting(waiting: Waiting): void {
  waiting.off?.()
  waiting.off = null
  if (waiting.timer !== null) clearTimeout(waiting.timer)
  waiting.timer = null
  const { batches } = waiting
  waiting.batches = []
  disposeAll(batches.flatMap(batch => batch.held))
}

/**
 * The world is disposed (its device gave back what the GPU holds): what waits on it and `held` are
 * let go now, and whatever is handed it later at once.
 */
export function freeWithWorld(world: FrameWorld, held: readonly Held[]): void {
  const waiting = waitingOn(world)
  waiting.disposed = true
  waiting.batches.push({ held, due: 0 })
  freeWaiting(waiting)
}

/** Whether `world` was disposed (`freeWithWorld`). */
export const isDisposed = (world: FrameWorld): boolean => worlds.get(world)?.disposed === true
