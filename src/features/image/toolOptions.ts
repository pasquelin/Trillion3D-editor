import { BRUSH_SETTINGS_BY_TOOL, BRUSH_SIZE, type BrushSetting } from '@/engines/canvas/brush'
import type { ShapeKind } from '@/engines/canvas/canvasState'
import { selectsWith, type CanvasTool } from '@/engines/canvas/canvasTool'
import { isRetouch } from '@/engines/canvas/retouch'
import { MAX_SIDES, MIN_SIDES, takesSides } from '@/engines/canvas/shapeGeometry'
import { MAX_TOLERANCE } from '@/engines/canvas/wand'
import { useShallow } from 'zustand/react/shallow'
import { act } from '@/core/actions/registry'
import { toolOf, useCanvasViews, type CanvasToolState } from '@/stores/canvasViews'
import type { ToolOptionsPatch } from './actions'

/** A number of the armed tool, set by its own name through `image.setTool`. */
type NumberOption = BrushSetting | 'sides' | 'strength' | 'tolerance' | 'modifyBy'

/**
 * Sets options of the armed tool of `path` — the bar's buttons, its menu, Details' Selection
 * section — through `image.setTool`, the action an agent calls.
 */
export const setToolOptions = (path: string, patch: ToolOptionsPatch) =>
  act('image.setTool', { path, ...patch }, 'ui')

/** A switch of the armed tool, set the same way. */
type SwitchOption = 'contiguous' | 'antiAlias' | 'sampleAll'

type Words = { labelKey: string; hintKey: string }

export type NumberRow = Words & {
  kind: 'number'
  of: NumberOption
  min: number
  max: number
  step: number
  /** What sets it to `value` through `image.setTool`. */
  patch: (value: number) => ToolOptionsPatch
  /**
   * How it reads on the bar, `{{value}}` filled: in picture pixels, or in its own words. Absent, a
   * decimal, as every 0-to-1 field of the editor shows one (`Readout`).
   */
  valueKey?: string
}

type SwitchRow = Words & {
  kind: 'switch'
  of: SwitchOption
  /** What sets it on or off through `image.setTool`. */
  patch: (on: boolean) => ToolOptionsPatch
}

export type OptionRow = NumberRow | SwitchRow

/**
 * What `row` reads off `held`: the brush's three numbers, the rest the tool's own. Off
 * `DEFAULT_TOOL`, what a fresh tab holds — what the row's reset puts back.
 */
export function valueOf(held: CanvasToolState, row: NumberRow): number
export function valueOf(held: CanvasToolState, row: SwitchRow): boolean
export function valueOf(held: CanvasToolState, row: OptionRow): number | boolean
export function valueOf(held: CanvasToolState, row: OptionRow): number | boolean {
  if (row.kind === 'switch') return held[row.of]
  const { of } = row
  return of === 'size' || of === 'hardness' || of === 'opacity' ? held.brush[of] : held[of]
}

/**
 * The values of `rows` on the hand over `path`, row by row — they alone: the hand changes on every
 * step of another slider, of [ and ], of a colour dragged, and the rows have nothing new to draw
 * then.
 */
export function useOptionValues(path: string, rows: readonly NumberRow[]): readonly number[]
export function useOptionValues(
  path: string,
  rows: readonly OptionRow[],
): readonly (number | boolean)[]
export function useOptionValues(
  path: string,
  rows: readonly OptionRow[],
): readonly (number | boolean)[] {
  return useCanvasViews(
    useShallow(state => {
      const held = toolOf(state, path)
      return rows.map(row => valueOf(held, row))
    }),
  )
}

/** Twenty steps across a 0-to-1 track: finer than that is a slider nobody can land on. */
const UNIT = { min: 0, max: 1, step: 0.05 }

/**
 * Every option of the picture's tools, once: its words, its bounds and how it reads — what a fresh
 * tab holds is the hand's own default (`DEFAULT_TOOL`). Which tool offers which, and where, is
 * `optionsOf`'s; the bar's menu and Details draw the rows from here (`ToolOptionRows`), never by
 * hand.
 */
const ROWS: {
  readonly [Of in NumberOption]: NumberRow & { of: Of }
} & { readonly [Of in SwitchOption]: SwitchRow & { of: Of } } = {
  size: {
    kind: 'number',
    of: 'size',
    patch: value => ({ size: value }),
    labelKey: 'imageTools.size',
    hintKey: 'imageTools.sizeHint',
    ...BRUSH_SIZE,
    step: 1,
    valueKey: 'imageTools.sizeValue',
  },
  hardness: {
    kind: 'number',
    of: 'hardness',
    patch: value => ({ hardness: value }),
    labelKey: 'imageTools.hardness',
    hintKey: 'imageTools.hardnessHint',
    ...UNIT,
  },
  opacity: {
    kind: 'number',
    of: 'opacity',
    patch: value => ({ opacity: value }),
    labelKey: 'imageTools.opacity',
    hintKey: 'imageTools.opacityHint',
    ...UNIT,
  },
  strength: {
    kind: 'number',
    of: 'strength',
    patch: value => ({ strength: value }),
    labelKey: 'imageTools.strength',
    hintKey: 'imageTools.strengthHint',
    ...UNIT,
  },
  sides: {
    kind: 'number',
    of: 'sides',
    patch: value => ({ sides: value }),
    labelKey: 'imageTools.sides',
    hintKey: 'imageTools.sidesHint',
    min: MIN_SIDES,
    max: MAX_SIDES,
    step: 1,
    valueKey: 'imageTools.sidesValue',
  },
  tolerance: {
    kind: 'number',
    of: 'tolerance',
    patch: value => ({ tolerance: value }),
    labelKey: 'imageTools.tolerance',
    hintKey: 'imageTools.toleranceHint',
    min: 0,
    max: MAX_TOLERANCE,
    step: 1,
    valueKey: 'imageTools.toleranceValue',
  },
  // The slider's reach, not the action's: a call goes to `MAX_REFINE`, a hand rarely past 100.
  modifyBy: {
    kind: 'number',
    of: 'modifyBy',
    patch: value => ({ modifyBy: value }),
    labelKey: 'imageTools.modifyBy',
    hintKey: 'imageTools.modifyByHint',
    min: 1,
    max: 100,
    step: 1,
    valueKey: 'imageTools.sizeValue',
  },
  contiguous: {
    kind: 'switch',
    of: 'contiguous',
    patch: value => ({ contiguous: value }),
    labelKey: 'imageTools.contiguous',
    hintKey: 'imageTools.contiguousHint',
  },
  antiAlias: {
    kind: 'switch',
    of: 'antiAlias',
    patch: value => ({ antiAlias: value }),
    labelKey: 'imageTools.antiAlias',
    hintKey: 'imageTools.antiAliasHint',
  },
  sampleAll: {
    kind: 'switch',
    of: 'sampleAll',
    patch: value => ({ sampleAll: value }),
    labelKey: 'imageTools.sampleAll',
    hintKey: 'imageTools.sampleAllHint',
  },
}

/**
 * What the settings menu of the options bar says it holds, tool by tool — the sentence its button
 * explains itself by. Exhaustive by the typecheck, as `BRUSH_SETTINGS_BY_TOOL`: a tool with no row
 * has none (null), and no menu; one given rows without its sentence fails `optionsOf`.
 */
const SETTINGS_HINTS: Readonly<Record<CanvasTool, string | null>> = {
  brush: 'imageTools.brushSettingsHint',
  pencil: 'imageTools.pencilSettingsHint',
  eraser: 'imageTools.pencilSettingsHint',
  clone: 'imageTools.cloneSettingsHint',
  heal: 'imageTools.healSettingsHint',
  spotHeal: 'imageTools.healSettingsHint',
  blur: 'imageTools.retouchSettingsHint',
  sharpen: 'imageTools.retouchSettingsHint',
  shape: 'imageTools.shapeSettingsHint',
  gradient: 'imageTools.gradientSettingsHint',
  quickSelect: 'imageTools.quickSettingsHint',
  wand: 'imageTools.wandSettingsHint',
  fill: null,
  text: null,
  select: null,
  move: null,
  hand: null,
  crop: null,
  picker: null,
  pen: 'imageTools.penSettingsHint',
  slice: null,
  textPath: null,
}

/** What the armed tool offers, and where. */
type ToolOptions = {
  /**
   * The quick ones, in the settings menu of the options bar — changed while working — and the
   * sentence that menu explains itself by. Null: the tool has none, and the bar no menu.
   */
  bar: { rows: readonly NumberRow[]; hintKey: string } | null
  /** How a selection tool takes pixels, in Details' Selection section: set once, then left. */
  selection: readonly OptionRow[]
}

/**
 * The options `tool` reads — `shape` naming the shape it draws —, split between the bar and
 * Details. The brush settings are the ones the engine reads too (`BRUSH_SETTINGS_BY_TOOL`); a
 * polygon's or a star's points join them, the blur's and sharpen's strength, the wand's tolerance.
 * What a selection tool keeps across clicks — the wand's contiguity, its edge and what it reads,
 * the quick selection's sampling, the radius of Image › Modify the selection — is Details'.
 */
export function optionsOf(tool: CanvasTool, shape: ShapeKind | null): ToolOptions {
  const ringed = shape !== null && takesSides(shape)
  const rows: NumberRow[] = [
    ...BRUSH_SETTINGS_BY_TOOL[tool].map(of => ROWS[of]),
    ...(ringed ? [ROWS.sides] : []),
    ...(isRetouch(tool) ? [ROWS.strength] : []),
    ...(tool === 'wand' ? [ROWS.tolerance] : []),
  ]
  const selection: OptionRow[] = [
    ...(tool === 'wand' ? [ROWS.contiguous, ROWS.antiAlias] : []),
    ...(tool === 'wand' || tool === 'quickSelect' ? [ROWS.sampleAll] : []),
    ...(selectsWith(tool) ? [ROWS.modifyBy] : []),
  ]
  if (rows.length === 0) return { bar: null, selection }
  // A polygon's and a star's menu holds their points as well: its sentence says so.
  const hintKey = ringed ? 'imageTools.ringSettingsHint' : SETTINGS_HINTS[tool]
  // Loud rather than a menu gone: the table's test reads every tool through here.
  if (!hintKey) throw new Error(`The ${tool} tool has settings but no sentence (SETTINGS_HINTS)`)
  return { bar: { rows, hintKey }, selection }
}
