import { z } from 'zod'
import { defined } from '@shared/guards'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import {
  KIND_SETTINGS,
  PARAM_RANGE,
  TONE_CHANNELS,
  type AdjustmentParams,
} from '@/engines/canvas/adjustmentParams'
import { ADJUSTMENT_KINDS } from '@/engines/canvas/canvasState'
import { setLayerAdjustment } from '@/engines/canvas/commands'
import { noProject } from '@/stores/project'
import { editing, LAYER_ID, layerOf, report, withPath } from './actionSupport'

/**
 * The settings of an adjustment layer as agents drive them: what the layer's Details shows, field
 * for field, for every kind — ADS's four dials and the editor's own. One undo step; a slider
 * dragged in the panel merges its steps.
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

const INPUT = withPath({
  layerId: LAYER_ID,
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
})

type Given = z.infer<typeof INPUT>

/** The fields of the input a setting is given by. */
function inputsOf(setting: keyof AdjustmentParams): readonly string[] {
  if (setting === 'levels') return ['channel', ...Object.keys(LEVELS.shape)]
  if (setting === 'curves') return ['channel', 'curve']
  if (setting === 'mixer') return Object.keys(MIXER.shape)
  return [setting]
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

export const ADJUSTMENT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'image.setAdjustment',
    title: 'actions.image.setAdjustment',
    description: `Sets the settings of an adjustment layer of a picture (default the active one), each kind reading its own: ${ADJUSTMENT_KINDS.map(kind => `${kind} (${KIND_SETTINGS[kind].flatMap(inputsOf).join(', ') || 'none'})`).join(', ')}. A field another kind reads is refused. What is left out is kept; image.get reports each adjustment layer’s settings. One undo step.`,
    input: INPUT,
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, layerId, ...given }) => {
      const edit = await editing(path)
      const chosen = edit.at()
      const layer = layerOf(chosen, layerId)
      if (layer.kind !== 'adjustment')
        throw new Error(`${layer.name} is not an adjustment layer: it has no settings to set`)
      const reads = KIND_SETTINGS[layer.adjustment].flatMap(inputsOf)
      const stray = Object.entries(given)
        .filter(([key, value]) => value !== undefined && !reads.includes(key))
        .map(([key]) => key)
      if (stray.length > 0)
        throw new Error(
          `${layer.name}, an adjustment of kind ${layer.adjustment}, reads ${reads.join(', ') || 'no setting'}, not ${stray.join(', ')}`,
        )
      const params = changed(layer.params, given)
      edit.step(() => setLayerAdjustment(layer.id, params), `${layer.name} already is so`)
      return report(edit.at())
    },
  }),
]
