import { anglesFromDirection, type SphericalAngles } from '@shared/domain/angles'
import { turnBy } from '@/engine/navigationMath'
import { gestureFor, type SkyboxGesture } from './sunDrag'

/**
 * The window-level gesture listeners of a sky: a drag turns the head, a drag that starts on the
 * sun moves it — ported from AI Desktop Studio's `skyboxPointer`. Held on the window after the
 * press: a drag does not end at the edge of the canvas.
 */
export function createSkyboxPointer(options: {
  canvas: HTMLCanvasElement
  /** The unit direction through a point of the canvas, in CSS pixels from its corner. */
  rayThrough: (x: number, y: number) => { x: number; y: number; z: number } | null
  /** A flat view draws on top of the canvas: nothing to turn, no sun to grab. */
  active: () => boolean
  sun: () => SphericalAngles
  look: () => SphericalAngles
  onLookChange: (look: SphericalAngles) => void
  onSunChange: (sun: SphericalAngles) => void
}): { dispose: () => void } {
  const { canvas } = options
  let gesture: SkyboxGesture | null = null
  let lastPointer: { x: number; y: number } | null = null

  const rayOf = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect()
    return options.rayThrough(event.clientX - box.left, event.clientY - box.top)
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !options.active()) return
    const direction = rayOf(event)
    if (!direction) return
    gesture = gestureFor(direction, options.sun())
    lastPointer = { x: event.clientX, y: event.clientY }
  }

  const onPointerMove = (event: PointerEvent) => {
    if (!gesture || !lastPointer) return
    if (gesture === 'sun') {
      const direction = rayOf(event)
      if (direction) options.onSunChange(anglesFromDirection(direction, options.sun()))
      return
    }
    // Dragging right turns the view left: the image follows the hand.
    const look = turnBy(
      options.look(),
      event.clientX - lastPointer.x,
      event.clientY - lastPointer.y,
    )
    lastPointer = { x: event.clientX, y: event.clientY }
    options.onLookChange(look)
  }

  const onPointerUp = () => {
    gesture = null
    lastPointer = null
  }

  canvas.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)

  return {
    dispose() {
      canvas.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    },
  }
}
