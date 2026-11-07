import { create } from 'zustand'
import { z } from 'zod'
import { GroundMaterialChannel } from '@/model/world'
import { SCULPT_AMOUNT, type SculptTool } from '@/shared/domain/reliefStroke'
import type { ExtraBrush } from './sculptSettings'

/**
 * The Landscape mode's working state: which layer is armed, which brush, and its size. AI
 * Desktop Studio keeps the same fields per scene view (`sceneViews.ts`: `armedWorld`,
 * `sculptMode`, `sculptTool`, `sculptRadius`, `sculptFalloff`, `sculptAmount`); one level is open
 * here at a time, so one set. Nothing here is saved in the level.
 */

export const ArmedWorld = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('relief'),
      id: z.string(),
      editId: z.string().nullable(),
      materialChannel: GroundMaterialChannel.optional(),
    }),
    z.object({
      kind: z.literal('scatter'),
      id: z.string(),
      materialChannel: GroundMaterialChannel.optional(),
    }),
  ])
  .nullable()
export type ArmedWorld = z.infer<typeof ArmedWorld>

/** The panel's slider bounds, the studio's own (`WorldToolsBrushes.tsx`). */
export const BRUSH = {
  amount: { min: 0.01, max: 1, step: 0.01, value: SCULPT_AMOUNT },
  falloff: { min: 0, max: 1, step: 0.05, value: 0 },
  radius: { min: 0.1, max: 50, step: 0.1, value: 2 },
}

/**
 * The tools of the viewport's column that draw nothing: the Manage tools, whose settings the
 * Landscape panel shows until their button at the bottom of the section runs.
 */
export const PanelTool = z.enum(['create', 'import', 'generate', 'resize', 'mirror'])
export type PanelTool = z.infer<typeof PanelTool>

/** A brush of the column: the studio's, then the sculpt tools it lacks. */
export type BrushTool = SculptTool | ExtraBrush

/** Every tool the column lights: the brushes, the scatter brush, and the panel tools. */
export type LandscapeTool = BrushTool | 'scatter' | PanelTool

/** The brushes that lay points or a gizmo, not a disk: no rings follow the pointer. */
export const POINT_TOOLS: ReadonlySet<LandscapeTool> = new Set<LandscapeTool>([
  'ramp',
  'spline',
  'copy',
])

/** The tools whose strip, road or line is drawn over the terrain (`terrainBrushGuides.ts`). */
export const GUIDE_TOOLS: ReadonlySet<LandscapeTool> = new Set<LandscapeTool>([
  'ramp',
  'spline',
  'mirror',
])

type LandscapeState = {
  armedWorld: ArmedWorld
  /** Whether a drag on the terrain runs the brush (the studio's `sculptMode`). */
  sculptMode: boolean
  sculptTool: BrushTool
  sculptRadius: number
  sculptFalloff: number
  sculptAmount: number
  /** A Manage tool picked in the column; the brush is off while one is. */
  panelTool: PanelTool | null
}

export const useLandscapeStore = create<LandscapeState>(() => ({
  armedWorld: null,
  sculptMode: false,
  sculptTool: 'raise',
  sculptRadius: BRUSH.radius.value,
  sculptFalloff: BRUSH.falloff.value,
  sculptAmount: BRUSH.amount.value,
  panelTool: null,
}))

/**
 * The tool the column shows lit and the panel shows the settings of, or none. Derived rather than
 * stored: the mask brush on a scatter layer IS the scatter brush, whichever way it was armed.
 */
export function litTool(state: LandscapeState): LandscapeTool | null {
  if (state.panelTool) return state.panelTool
  if (!state.sculptMode) return null
  return state.sculptTool === 'paint' && state.armedWorld?.kind === 'scatter'
    ? 'scatter'
    : state.sculptTool
}
