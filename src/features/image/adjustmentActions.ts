import { z } from 'zod'
import { defined } from '@shared/guards'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import {
  KIND_SETTINGS,
  neutralParams,
  PARAM_RANGE,
  TONE_CHANNELS,
  type AdjustmentKind,
  type AdjustmentParams,
} from '@/engines/canvas/adjustmentParams'
import {
  ADJUSTMENT_KINDS,
  adjustmentsOf,
  layerAdjustment,
  type Layer,
  type LayerAdjustment,
} from '@/engines/canvas/canvasState'
import { setLayerAdjustment } from '@/engines/canvas/commands'
import {
  addLayerAdjustment,
  changeLayerAdjustment,
  moveLayerAdjustment,
  removeLayerAdjustment,
} from '@/engines/canvas/commandsAdjustments'
import { newId } from '@/helpers/ids'
import { revealCanvasLayer } from '@/stores/canvases'
import { pickedAdjustmentOf, useCanvasViews } from '@/stores/canvasViews'
import { noProject } from '@/stores/project'
import {
  editing,
  engineOf,
  LAYER_ID,
  layerOf,
  pickLayers,
  report,
  stackOf,
  withPath,
} from './actionSupport'
import { adjustmentOperation, cleared } from './layerRules'
import { FLOAT_GRADES } from '@/engines/canvas/floatRules'

/**
 * The adjustments of a layer as agents drive them — added, set, moved, deleted, picked — and the
 * settings of an adjustment layer of the old kind, which a picture saved before still holds: what
 * Details shows, field for field, for every kind — ADS's four dials and the editor's own. Each
 * edit is one undo step; a slider dragged in the panel merges its steps.
 */

const ranged = (range: { min: number; max: number }, what: string) =>
  z.number().min(range.min).max(range.max).optional().describe(what)

/** The settings set straight on the layer, each its `AdjustmentParams` field of the same name. */
const STRAIGHT = z.object({
  exposure: ranged(PARAM_RANGE.exposure, 'exposure: stops, each doubling or halving the light'),
  brightness: ranged(PARAM_RANGE.brightness, 'brightnessContrast: -100 to 100'),
  contrast: ranged(PARAM_RANGE.contrast, 'contrast, brightnessContrast: -100 flat to 100 hard'),
  hue: ranged(PARAM_RANGE.hue, 'hueSaturation: degrees round the wheel, or the one hue colorized'),
  saturation: ranged(PARAM_RANGE.saturation, 'saturation, hueSaturation: -100 grey to 100 vivid'),
  lightness: ranged(PARAM_RANGE.lightness, 'hueSaturation: -100 black to 100 white'),
  colorize: z.boolean().optional().describe('hueSaturation: one hue over the greys'),
  temperature: ranged(PARAM_RANGE.temperature, 'temperature: -100 cooler (blue) to 100 warmer'),
  threshold: ranged(PARAM_RANGE.threshold, 'threshold: the grey above which a pixel turns white'),
  tones: ranged(PARAM_RANGE.tones, 'posterize: how many tones each channel keeps'),
})

/** One channel's levels, the channel given apart. */
const LEVELS = z.object({
  inputBlack: ranged(PARAM_RANGE.inputBlack, 'levels: the tone that turns black'),
  gamma: ranged(PARAM_RANGE.gamma, 'levels: the middle tones, above 1 lighter'),
  inputWhite: ranged(PARAM_RANGE.inputWhite, 'levels: the tone that turns white'),
  outputBlack: ranged(PARAM_RANGE.outputBlack, 'levels: the darkest tone kept'),
  outputWhite: ranged(PARAM_RANGE.outputWhite, 'levels: the lightest tone kept'),
})

/** The black & white mix, hue by hue. */
const MIXER = z.object({
  reds: ranged(PARAM_RANGE.mixer, 'blackWhite: per cent, how light the reds turn'),
  yellows: ranged(PARAM_RANGE.mixer, 'blackWhite: per cent, how light the yellows turn'),
  greens: ranged(PARAM_RANGE.mixer, 'blackWhite: per cent, how light the greens turn'),
  cyans: ranged(PARAM_RANGE.mixer, 'blackWhite: per cent, how light the cyans turn'),
  blues: ranged(PARAM_RANGE.mixer, 'blackWhite: per cent, how light the blues turn'),
  magentas: ranged(PARAM_RANGE.mixer, 'blackWhite: per cent, how light the magentas turn'),
})

/** The settings of every kind, each optional: what a call sets of the kind it names. */
const SETTINGS = {
  channel: z
    .enum(TONE_CHANNELS)
    .optional()
    .describe('levels and curves: the channel set, default rgb (all three)'),
  curve: z
    .array(z.object({ t: z.number().min(0).max(1), value: z.number().min(0).max(1) }))
    .min(2)
    .max(32)
    .optional()
    .describe('curves: points, t the tone in and value the tone out, 0 to 1'),
  ...STRAIGHT.shape,
  ...LEVELS.shape,
  ...MIXER.shape,
}

const ADJUSTMENT_ID = z
  .string()
  .optional()
  .describe(
    'One of the layer’s adjustments, by id (image.get lists them under each layer). Default: the one selected in the Layers panel, else the layer’s only one',
  )

type Given = Partial<{
  [K in keyof typeof SETTINGS]: z.infer<(typeof SETTINGS)[K]>
}>

/** The fields of the input a setting is given by. */
function inputsOf(setting: keyof AdjustmentParams): readonly string[] {
  if (setting === 'levels') return ['channel', ...Object.keys(LEVELS.shape)]
  if (setting === 'curves') return ['channel', 'curve']
  if (setting === 'mixer') return Object.keys(MIXER.shape)
  return [setting]
}

/** What each kind reads, as the descriptions list it. */
const KINDS_READ = ADJUSTMENT_KINDS.map(
  kind => `${kind} (${KIND_SETTINGS[kind].flatMap(inputsOf).join(', ') || 'none'})`,
).join(', ')

/** Refuses a field `kind` does not read, saying what it reads: a setting set on nothing. */
function readsOnly(kind: AdjustmentKind, given: Given, who: string): void {
  const reads = KIND_SETTINGS[kind].flatMap(inputsOf)
  const stray = Object.entries(given)
    .filter(([key, value]) => value !== undefined && !reads.includes(key))
    .map(([key]) => key)
  if (stray.length > 0)
    throw new Error(
      `${who}, an adjustment of kind ${kind}, reads ${reads.join(', ') || 'no setting'}, not ${stray.join(', ')}`,
    )
}

/**
 * The layer's settings with what the call gives laid over them. Each part read through its own
 * schema, which keeps that part's fields and drops the rest.
 */
function changed(params: AdjustmentParams, given: Given): AdjustmentParams {
  const channel = given.channel ?? 'rgb'
  const levels = { ...params.levels[channel], ...defined(LEVELS.parse(given)) }
  return {
    ...params,
    ...defined(STRAIGHT.parse(given)),
    levels: { ...params.levels, [channel]: levels },
    curves: given.curve ? { ...params.curves, [channel]: given.curve } : params.curves,
    mixer: { ...params.mixer, ...defined(MIXER.parse(given)) },
  }
}

const anySetting = (given: Given): boolean => Object.values(given).some(one => one !== undefined)

/**
 * The adjustment of `layer` an action means: the one named, else the one picked under it in the
 * Layers panel, else its only one — refused with the ids it has when that leaves none.
 */
function adjustmentOf(path: string, layer: Layer, adjustmentId: string | undefined) {
  const list = adjustmentsOf(layer)
  const picked = pickedAdjustmentOf(useCanvasViews.getState(), path, stackOf(path))
  const only = list.length === 1 ? list[0]?.id : undefined
  const id = adjustmentId ?? (picked?.layer.id === layer.id ? picked.adjustment.id : only)
  const found = list.find(one => one.id === id)
  if (found) return found
  const ids = list.map(one => `${one.id} (${one.kind})`).join(', ')
  throw new Error(
    list.length === 0
      ? `${layer.name} has no adjustment: add one with image.addAdjustment`
      : id === undefined
        ? `${layer.name} has several adjustments: name one with adjustmentId — ${ids}`
        : `${layer.name} has no adjustment ${id}: its adjustments are ${ids}`,
  )
}

/**
 * An adjustment picked, its layer armed: what Details then shows, as a click on its row does — its
 * row shown, every fold over it opened.
 */
function pickAdjustment(path: string, layer: Layer, adjustment: LayerAdjustment): void {
  pickLayers(path, [layer.id])
  revealCanvasLayer(path, layer.id)
  useCanvasViews.getState().setPickedAdjustment(path, adjustment.id)
}

export const ADJUSTMENT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.addAdjustment',
    title: 'actions.image.addAdjustment',
    description: `Adds an adjustment to a layer of a picture (default the active one): a grading it carries, as an effect, that grades that layer alone — a pixel, text or shape layer, or a group as one — never the layers under it. On a float picture (.hdr, .exr: depth in image.get) only those that work on light past 1: ${FLOAT_GRADES.join(', ')} (exposure in stops, a multiplier of the linear light; contrast about middle grey 0.18) — the others read tones between 0 and 1 and are refused. It goes on top of the layer’s adjustments, the last to grade, and becomes the one selected, Details showing its settings. kind: ${ADJUSTMENT_KINDS.join(', ')}; settings by kind, as image.setAdjustment takes them: ${KINDS_READ}. One undo step. Returns its id (adjustmentId) and what image.get returns.`,
    input: withPath({ layerId: LAYER_ID, kind: z.enum(ADJUSTMENT_KINDS), ...SETTINGS }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, kind, ...given }) => {
      const edit = await editing(path)
      const at = edit.at()
      const layer = layerOf(at, layerId)
      cleared(adjustmentOperation(kind), at, edit.stack(), { layer })
      readsOnly(kind, given, 'A new adjustment')
      const adjustment = {
        ...layerAdjustment(newId(), kind),
        params: changed(neutralParams(), given),
      }
      edit.step(
        () => addLayerAdjustment(layer.id, adjustment),
        `${layer.name} could not take the adjustment`,
      )
      pickAdjustment(edit.at(), layer, adjustment)
      return { adjustmentId: adjustment.id, ...(await report(edit.at())) }
    },
  }),
  defineAction({
    name: 'image.setAdjustment',
    title: 'actions.image.setAdjustment',
    description: `Sets an adjustment of a layer of a picture (layerId default the active layer; adjustmentId default the one selected, else its only one): its settings, each kind reading its own — ${KINDS_READ} — whether it shows (visible) and how much of the graded layer shows over the layer as it was (opacity, 0 to 1). A setting another kind reads is refused. An adjustment layer of the old kind, which a picture saved before may hold, takes its settings here too (layerId alone); its eye and opacity are image.setLayer’s. What is left out is kept; image.get reports each layer’s adjustments. One undo step.`,
    input: withPath({
      layerId: LAYER_ID,
      adjustmentId: ADJUSTMENT_ID,
      visible: z
        .boolean()
        .optional()
        .describe('Whether the adjustment grades its layer: false keeps it, doing nothing'),
      opacity: z
        .number()
        .min(0)
        .max(1)
        .optional()
        .describe('0 to 1: how much of the graded layer shows over the layer as it was'),
      ...SETTINGS,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, adjustmentId, visible, opacity, ...given }) => {
      const edit = await editing(path)
      const at = edit.at()
      const layer = layerOf(at, layerId)
      if (layer.kind === 'adjustment') {
        if (adjustmentId !== undefined || visible !== undefined || opacity !== undefined)
          throw new Error(
            `${layer.name} is an adjustment layer, a grading itself: it carries no adjustment, and its eye and opacity are image.setLayer’s`,
          )
        readsOnly(layer.adjustment, given, layer.name)
        const params = changed(layer.params, given)
        edit.step(() => setLayerAdjustment(layer.id, params), `${layer.name} already is so`)
        return report(edit.at())
      }
      const adjustment = adjustmentOf(at, layer, adjustmentId)
      readsOnly(adjustment.kind, given, `${layer.name}’s ${adjustment.kind}`)
      const changes = defined({
        visible,
        opacity,
        params: anySetting(given) ? changed(adjustment.params, given) : undefined,
      })
      if (Object.keys(changes).length === 0)
        throw new Error('Nothing to set: give a setting of its kind, visible or opacity')
      edit.step(
        () => changeLayerAdjustment(layer.id, adjustment.id, changes),
        `${layer.name}’s ${adjustment.kind} already is so`,
      )
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.removeAdjustment',
    title: 'actions.image.removeAdjustment',
    description:
      'Deletes an adjustment of a layer of a picture (layerId default the active layer; adjustmentId default the one selected in the Layers panel, else its only one) — what the Layers panel’s delete button and the Delete key do while one is selected. The layer stays. ⌘Z gives it back. One undo step.',
    input: withPath({ layerId: LAYER_ID, adjustmentId: ADJUSTMENT_ID }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, adjustmentId }) => {
      const edit = await editing(path)
      const at = edit.at()
      const layer = layerOf(at, layerId)
      const adjustment = adjustmentOf(at, layer, adjustmentId)
      // Picked, it is let go with it, and Details goes back to the layer (`letGoOfStalePicks`).
      edit.step(
        () => removeLayerAdjustment(layer.id, adjustment.id),
        `${layer.name}’s ${adjustment.kind} could not be deleted`,
      )
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.moveAdjustment',
    title: 'actions.image.moveAdjustment',
    description:
      'Moves an adjustment of a layer of a picture among that layer’s adjustments (layerId default the active layer; adjustmentId default the one selected, else its only one), which grade the layer one after another, bottom first — a drag of its row in the Layers panel. One undo step.',
    input: withPath({
      layerId: LAYER_ID,
      adjustmentId: ADJUSTMENT_ID,
      index: z
        .number()
        .int()
        .min(0)
        .describe(
          'Its place, bottom first: 0 grades first and is listed last under the layer; past the end, the top',
        ),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, adjustmentId, index }) => {
      const edit = await editing(path)
      const at = edit.at()
      const layer = layerOf(at, layerId)
      const adjustment = adjustmentOf(at, layer, adjustmentId)
      edit.step(
        () => moveLayerAdjustment(layer.id, adjustment.id, index),
        `${layer.name}’s ${adjustment.kind} already is there`,
      )
      return report(edit.at())
    },
  }),
  defineAction({
    name: 'image.selectAdjustment',
    title: 'actions.image.selectAdjustment',
    description:
      'Selects an adjustment of a layer of a picture, as a click on its row in the Layers panel does: its layer becomes the active one, alone, and Details shows the adjustment’s settings; the Delete key and the panel’s delete button then delete it. image.selectLayers selects the layer itself again. image.get says which is selected (selectedAdjustment). Not an undo step.',
    input: withPath({ layerId: LAYER_ID, adjustmentId: ADJUSTMENT_ID }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, layerId, adjustmentId }) => {
      const chosen = (await engineOf(path)).at()
      const layer = layerOf(chosen, layerId)
      pickAdjustment(chosen, layer, adjustmentOf(chosen, layer, adjustmentId))
      return report(chosen)
    },
  }),
]
