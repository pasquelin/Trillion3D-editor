import type { CanvasTool } from './canvasTool'

/**
 * The blur and sharpen brushes' names and default, apart from Pixi so the bar, the actions and
 * the stores read them without pulling the passes in (`retouchFilter`).
 */

/** The two brushes that rework the pixels already under them rather than laying new ones. */
export type RetouchEffect = Extract<CanvasTool, 'blur' | 'sharpen'>

export const isRetouch = (tool: CanvasTool): tool is RetouchEffect =>
  tool === 'blur' || tool === 'sharpen'

/** Halfway: a visible softening or crispening at once, room either way on the slider. */
export const DEFAULT_STRENGTH = 0.5

/** The tools whose strokes read their own surface through a copy: clone stamp, blur, sharpen. */
export const samplesSurface = (tool: CanvasTool): boolean => tool === 'clone' || isRetouch(tool)
