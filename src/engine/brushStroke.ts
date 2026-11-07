import { STROKE_SPACING, strokeDabs } from '@/shared/domain/reliefStroke'
import { writeLog } from '@/stores/editor'
import { messageOf } from '@shared/guards'

/**
 * What the Landscape and the Foliage brushes share in the viewport: the pen's pressure, the dabs
 * a move lays, and the queue that commits them in the order the pointer laid them.
 */

type Point = { x: number; z: number }

/** A world (x, z), as a stroke's dabs and the brush actions take it. */
export type XZ = readonly [number, number]

/** Takes a press before the camera controls, the gizmo and the picking hear it. */
export function takePress(event: PointerEvent, canvas: HTMLCanvasElement): void {
  event.stopImmediatePropagation()
  event.preventDefault()
  canvas.setPointerCapture?.(event.pointerId)
}

/** A pen's pressure, 0 to 1; a mouse or a finger presses fully. */
export const pressureOf = (event: PointerEvent): number =>
  event.pointerType === 'pen' && event.pressure > 0 ? Math.min(event.pressure, 1) : 1

/**
 * The dabs from where the stroke last laid one to `at`, a quarter of `radius` apart and never
 * closer than `floor` metres; the stroke's `last` moves to the last of them.
 */
export function dabsTo(
  stroke: { last: Point },
  at: Point,
  radius: number,
  floor: number,
): [number, number][] {
  const dabs = strokeDabs(stroke.last, at, Math.max(radius * STROKE_SPACING, floor))
  const last = dabs.at(-1)
  if (last) stroke.last = last
  return dabs.map(dab => [dab.x, dab.z])
}

/**
 * The dab centres of a path an action is handed: its first point, then one every quarter of
 * `radius` (`STROKE_SPACING`), never closer than `floor` metres.
 */
export function dabsOf(points: readonly XZ[], radius: number, floor = 0.01): XZ[] {
  const [first, ...rest] = points
  if (!first) return []
  const stroke = { last: { x: first[0], z: first[1] } }
  return [first, ...rest.flatMap(([x, z]) => dabsTo(stroke, { x, z }, radius, floor))]
}

/**
 * Steps run one after another, a failed one logged under `source` without stopping the next.
 * `dabs` joins a batch still waiting its turn for the same `run` and `share`: a run slower than a
 * frame (an erosion, a wide brush) otherwise paid its commit — pack, level edit, surface, panels —
 * once for every pointer move piled up behind it.
 */
export type StrokeQueue = {
  push(step: () => unknown): void
  dabs(
    dabs: readonly XZ[],
    run: (dabs: readonly XZ[], share: number) => unknown,
    share?: number,
  ): void
}

export function strokeQueue(source: string): StrokeQueue {
  let queue: Promise<unknown> = Promise.resolve()
  let waiting: { dabs: XZ[]; run: unknown; share: number } | null = null
  const push = (step: () => unknown) => {
    // Nothing joins a batch from before this step: it would run ahead of it.
    waiting = null
    queue = queue.then(step).catch(error => writeLog('warning', source, messageOf(error)))
  }
  return {
    push,
    dabs(dabs, run, share = 1) {
      if (!dabs.length) return
      if (waiting && waiting.run === run && waiting.share === share) {
        waiting.dabs.push(...dabs)
        return
      }
      const batch = { dabs: [...dabs], run, share }
      push(() => {
        if (waiting === batch) waiting = null
        return run(batch.dabs, share)
      })
      waiting = batch
    },
  }
}
