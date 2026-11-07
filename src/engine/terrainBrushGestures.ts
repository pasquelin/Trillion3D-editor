import { act } from '@/core/actions/registry'
import { BRUSH, useLandscapeStore } from '@/features/landscape/landscapeStore'
import { bound } from '@/shared/numeric'
import { takePress } from './brushStroke'

/**
 * Ctrl+Alt+right drag changes the brush size and falloff: with a Landscape brush in hand, Ctrl+Alt
 * and a drag sizes the brush right and left and fades it up and down, through `terrain.setBrush`.
 * The press is taken before the camera hears it; on a Mac, Ctrl+click is the right click, so the
 * left button counts.
 */

/** Pixels of drag that double the radius, and that move the falloff from 0 to 1. */
const DOUBLE_EVERY = 150
const FALLOFF_SPAN = 300

export function createSizeDrag(
  canvas: HTMLCanvasElement,
  armed: () => boolean,
): { dispose(): void } {
  let start: { x: number; y: number; radius: number; falloff: number } | null = null
  /** Whether the last press was this drag: its context menu is not opened. */
  let swallowMenu = false

  const press = (event: PointerEvent) => {
    if (event.target !== canvas || !event.ctrlKey || !event.altKey || !armed()) return
    if (event.button !== 2 && event.button !== 0) return
    takePress(event, canvas)
    const brush = useLandscapeStore.getState()
    start = {
      x: event.clientX,
      y: event.clientY,
      radius: brush.sculptRadius,
      falloff: brush.sculptFalloff,
    }
    swallowMenu = true
  }

  const move = (event: PointerEvent) => {
    if (!start) return
    event.stopImmediatePropagation()
    const radius = start.radius * 2 ** ((event.clientX - start.x) / DOUBLE_EVERY)
    const falloff = start.falloff + (start.y - event.clientY) / FALLOFF_SPAN
    act('terrain.setBrush', {
      radius: bound(radius, BRUSH.radius),
      // Finer than the slider's step: a drag fades smoothly.
      falloff: bound(falloff, { ...BRUSH.falloff, step: 0.01 }),
    })
  }

  const release = () => {
    start = null
  }

  const menu = (event: MouseEvent) => {
    if (!swallowMenu) return
    swallowMenu = false
    event.preventDefault()
  }

  window.addEventListener('pointerdown', press, { capture: true })
  window.addEventListener('pointermove', move, { capture: true })
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', release)
  canvas.addEventListener('contextmenu', menu)
  return {
    dispose() {
      window.removeEventListener('pointerdown', press, { capture: true })
      window.removeEventListener('pointermove', move, { capture: true })
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
      canvas.removeEventListener('contextmenu', menu)
    },
  }
}
