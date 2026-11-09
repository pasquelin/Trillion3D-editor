import {
  mdiFitToScreenOutline,
  mdiMagnifyMinusOutline,
  mdiMagnifyPlusOutline,
  mdiNumeric1BoxOutline,
} from '@mdi/js'
import type { CommandId } from '@shared/domain/command'
import type { ZoomStep } from '@/engines/canvas/viewport'

/**
 * The four ways a canvas's view moves, together: the zoom bar (`ZoomBar`), the menus' rows and the
 * action an agent calls each read them from here, in the order the menus list them.
 */
export const ZOOM_STEPS: readonly ZoomStep[] = ['in', 'out', 'fit', 'actual']

/** The command whose key takes each step: the zoom bar shows it, the menus' rows run it. */
export const ZOOM_COMMANDS: Readonly<Record<ZoomStep, CommandId>> = {
  in: 'canvas.zoomIn',
  out: 'canvas.zoomOut',
  fit: 'canvas.zoomFit',
  actual: 'canvas.zoomActual',
}

/** Each step's glyph, on the zoom bar's buttons and on the menus' rows alike. */
export const ZOOM_ICONS: Readonly<Record<ZoomStep, string>> = {
  in: mdiMagnifyPlusOutline,
  out: mdiMagnifyMinusOutline,
  fit: mdiFitToScreenOutline,
  actual: mdiNumeric1BoxOutline,
}
