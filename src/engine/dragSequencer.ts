import { withinClick } from './marqueeSelection'
import { maskOf, type Gesture } from './navigationMath'

/**
 * The life of a camera drag, shared by the editor's eye (`navigation.ts`) and the other views of
 * the quad layout (`paneNavigation.ts`): a press holds it, each move steps it by the pixels the
 * pointer travelled, a release or a button found up ends it, and a burst of wheel notches counts
 * as one gesture once the wheel rests. What a step does to the camera stays each view's own.
 */

/** How long the wheel rests before its notches count as one gesture done. */
const WHEEL_SETTLES_MS = 250

export type HeldDrag = {
  kind: Gesture
  pointerId: number
  /** The button that named the gesture: its bit gone from `buttons` ends the drag. */
  button: number
  /** Where the pointer stood at the last step, client pixels. */
  x: number
  y: number
  /** A step moved the camera: a drag that never did is a click, and settles nothing. */
  moved: boolean
}

/** The parts of a `PointerEvent` a drag reads, so a test never builds a real one. */
type DragPointer = {
  pointerId: number
  button: number
  buttons: number
  clientX: number
  clientY: number
}

type DragSequencerOptions<D extends HeldDrag> = {
  /** What a press captures its pointer on, so the drag goes on outside the view. */
  canvas: Pick<Element, 'setPointerCapture'>
  /** Which release of the drag's pointer ends it: `namingButton`, only once the button that named
   *  the gesture comes up or none is left down (the editor's eye, which also reads a chord's
   *  button let go from a move); `anyButton`, the first one up (a pane of the quad layout). */
  release: 'namingButton' | 'anyButton'
  /** A step of the drag, by the client pixels travelled since the last one. */
  step(drag: D, deltaX: number, deltaY: number): void
  /** A drag that moved the camera ended. */
  settled(drag: D): void
  /** The wheel rested after a burst of notches. */
  wheelSettled(): void
}

export function createDragSequencer<D extends HeldDrag>(options: DragSequencerOptions<D>) {
  let drag: D | null = null
  let wheelResting: ReturnType<typeof setTimeout> | null = null

  const end = (): void => {
    const ended = drag
    drag = null
    if (ended?.moved) options.settled(ended)
  }

  return {
    /** The drag under way, or null. */
    get drag(): D | null {
      return drag
    },
    /** A burst of wheel notches not yet settled. */
    get wheeling(): boolean {
      return wheelResting !== null
    },
    /** A press starts `next`: the drag before ends, the pointer is captured. */
    press(next: D): void {
      end()
      drag = next
      try {
        options.canvas.setPointerCapture(next.pointerId)
      } catch {
        // A pointer already gone: the window's listeners still end the drag.
      }
    },
    /** Takes `next` up as it is — a finger landing or left down —: the drag before is dropped
     *  unsettled, and nothing is captured. */
    hold(next: D): void {
      drag = next
    },
    move(event: DragPointer): void {
      const current = drag
      if (!current || event.pointerId !== current.pointerId) return
      // `buttons` is the reading that cannot lie: a release swallowed elsewhere ends it here.
      if ((event.buttons & maskOf(current.button)) === 0) return end()
      const deltaX = event.clientX - current.x
      const deltaY = event.clientY - current.y
      // A walk waits for the pointer to leave a click's reach: a hand that shakes on a click still
      // selects. The first step then covers the whole way from the press.
      if (current.kind === 'walk' && !current.moved && withinClick(deltaX, deltaY)) return
      current.x = event.clientX
      current.y = event.clientY
      if (deltaX === 0 && deltaY === 0) return
      current.moved = true
      options.step(current, deltaX, deltaY)
    },
    release(event: DragPointer): void {
      if (!drag || event.pointerId !== drag.pointerId) return
      // Under `namingButton`, the button that NAMED the gesture ends it, even with another down.
      if (options.release === 'anyButton' || event.buttons === 0 || event.button === drag.button)
        end()
    },
    end,
    /** A wheel notch spent: the burst settles once the wheel rests that long. */
    wheeled(): void {
      if (wheelResting !== null) clearTimeout(wheelResting)
      wheelResting = setTimeout(() => {
        wheelResting = null
        options.wheelSettled()
      }, WHEEL_SETTLES_MS)
    },
    /** The view is taken down: a burst still running settles nothing. */
    dispose(): void {
      if (wheelResting !== null) clearTimeout(wheelResting)
    },
  }
}
