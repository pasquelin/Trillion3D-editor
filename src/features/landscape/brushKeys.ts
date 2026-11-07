import { act } from '@/core/actions/registry'
import { bound } from '@/shared/numeric'
import { useEditorStore } from '@/stores/editor'
import { BRUSH, useLandscapeStore } from './landscapeStore'

/**
 * The brush keys: ] and [ grow and shrink the brush by 5 %, at least one slider step, with
 * ⌘ (Ctrl) the strength and with ⇧⌘ the falloff — each through `terrain.setBrush`.
 */

type BrushKnob = 'radius' | 'strength' | 'falloff'

/** The step: 5 % of the value, never less than `least`, held inside the bounds. */
export function stepped(
  value: number,
  increase: boolean,
  least: number,
  bounds: { min: number; max: number },
): number {
  const scaled = value * (increase ? 1.05 : 0.95)
  const next = increase ? Math.max(scaled, value + least) : Math.min(scaled, value - least)
  // Snapped to the step, so a value the slider shows is the value the brush holds.
  return bound(next, { ...bounds, step: least })
}

/** The knob's value now, its bounds, and the least step a key moves it by. */
const KNOBS = {
  radius: {
    read: () => useLandscapeStore.getState().sculptRadius,
    bounds: BRUSH.radius,
    least: 0.1,
  },
  strength: {
    read: () => useLandscapeStore.getState().sculptAmount,
    bounds: BRUSH.amount,
    least: 0.05,
  },
  falloff: {
    read: () => useLandscapeStore.getState().sculptFalloff,
    bounds: BRUSH.falloff,
    least: 0.05,
  },
} satisfies Record<
  BrushKnob,
  { read: () => number; bounds: { min: number; max: number }; least: number }
>

/** One press of a brush key, in Landscape mode only: elsewhere the brush is not in hand. */
export function stepBrush(knob: BrushKnob, increase: boolean): void {
  if (useEditorStore.getState().mode !== 'landscape') return
  const { read, bounds, least } = KNOBS[knob]
  act('terrain.setBrush', { [knob]: stepped(read(), increase, least, bounds) })
}
