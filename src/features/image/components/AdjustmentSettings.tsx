import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import {
  KIND_SETTINGS,
  LEVEL_FIELDS,
  MIXER_HUES,
  neutralParams,
  PARAM_RANGE,
  TONE_CHANNELS,
  type AdjustmentParams,
  type ToneChannel,
} from '@/engines/canvas/adjustmentParams'
import type { AdjustmentKind } from '@/engines/canvas/canvasState'
import { ToggleRow } from '@/features/details/fields'
import { CurveField } from '@/components/CurveField'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT } from '@/helpers/tooltip'
import { ADJUSTMENT_WORDS, CHANNEL_NAMES, PARAM_WORDS, type ParamWord } from './layerWords'

type SettingsProps = {
  path: string
  kind: AdjustmentKind
  params: AdjustmentParams
  /** Whose: a layer's adjustment (`adjustmentId`), or an adjustment layer of the old kind. */
  target: { layerId: string; adjustmentId?: string }
}

const NEUTRAL = neutralParams()

/** The sliders finer than a whole step: stops and gamma read in hundredths. */
const FINE: Partial<Record<ParamWord, number>> = { exposure: 0.01, gamma: 0.01 }

/**
 * A grading's settings — a layer's adjustment, or an adjustment layer of the old kind — the ones
 * its kind reads (`KIND_SETTINGS`), each field the `image.setAdjustment` input of the same name, a
 * slider dragged being one undo step. Levels and curves edit one channel at a time, all three
 * together first, as every image editor opens them. Invert has nothing to set.
 */
export function AdjustmentSettings({ path, kind, params, target }: SettingsProps) {
  const { t } = useTranslation()
  const [channel, setChannel] = useState<ToneChannel>('rgb')
  const set = (fields: Record<string, unknown>) =>
    act('image.setAdjustment', { path, ...target, ...fields }, 'ui')

  const slider = (
    word: ParamWord,
    value: number,
    neutral: number,
    range: { min: number; max: number },
    extra: Record<string, unknown> = {},
  ) => (
    <SliderField
      key={word}
      {...EDIT_GESTURE}
      label={t(PARAM_WORDS[word].label)}
      hint={HINT_LEFT(t(PARAM_WORDS[word].hint))}
      value={value}
      min={range.min}
      max={range.max}
      step={FINE[word] ?? 1}
      scId={`image.adjustment.${word}`}
      onChange={next => set({ ...extra, [word]: next })}
      onReset={resetTo(value, neutral, next => set({ ...extra, [word]: next }))}
    />
  )

  const channelField = (
    <SelectField<ToneChannel>
      key="channel"
      label={t(PARAM_WORDS.channel.label)}
      hint={HINT_LEFT(t(PARAM_WORDS.channel.hint))}
      value={channel}
      options={TONE_CHANNELS.map(one => ({ value: one, label: t(CHANNEL_NAMES[one]) }))}
      scId="image.adjustment.channel"
      onChange={setChannel}
    />
  )

  const rows = (setting: keyof AdjustmentParams): ReactNode[] => {
    switch (setting) {
      case 'colorize':
        return [
          <ToggleRow
            key="colorize"
            label={t(PARAM_WORDS.colorize.label)}
            hint={t(PARAM_WORDS.colorize.hint)}
            value={params.colorize}
            scId="image.adjustment.colorize"
            onChange={colorize => set({ colorize })}
          />,
        ]
      case 'levels':
        return [
          channelField,
          ...LEVEL_FIELDS.map(field =>
            slider(
              field,
              params.levels[channel][field],
              NEUTRAL.levels[channel][field],
              PARAM_RANGE[field],
              { channel },
            ),
          ),
        ]
      case 'curves':
        return [
          channelField,
          <CurveField
            key="curve"
            label={t(PARAM_WORDS.curve.label)}
            hint={HINT_LEFT(t(PARAM_WORDS.curve.hint))}
            points={params.curves[channel]}
            top={1}
            scId={`image.adjustment.curve.${channel}`}
            // Held to the square: a point dragged above the top edge is white, not past it.
            onChange={points =>
              set({
                channel,
                curve: points.map(point => ({ t: point.t, value: Math.min(1, point.value) })),
              })
            }
            onReset={() => set({ channel, curve: NEUTRAL.curves[channel] })}
          />,
        ]
      case 'mixer':
        return MIXER_HUES.map(hue =>
          slider(hue, params.mixer[hue], NEUTRAL.mixer[hue], PARAM_RANGE.mixer),
        )
      default:
        return [slider(setting, params[setting], NEUTRAL[setting], PARAM_RANGE[setting])]
    }
  }

  const shown = KIND_SETTINGS[kind].flatMap(rows)
  if (shown.length === 0) return null
  return (
    <PropertySection title={t(ADJUSTMENT_WORDS[kind].label)} scId="image.adjustment">
      {shown}
    </PropertySection>
  )
}
