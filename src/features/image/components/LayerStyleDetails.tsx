import { useTranslation } from 'react-i18next'
import type { BlendMode } from '@shared/domain/canvasBlend'
import { colourOf } from '@shared/domain/color'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import type { KeyPrefix } from '@/components/unionChoices'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import type { CanvasState, Layer, LayerStyle, LayerStyleKind } from '@/engines/canvas/canvasState'
import {
  defaultStyle,
  GLOW_SOURCES,
  STROKE_POSITIONS,
  STYLE_FIELDS,
  styleRange,
  type StyleField,
  type StyleNumber,
} from '@/engines/canvas/layerStyles'
import { ChoiceRow, ColorRow } from '@/features/details/fields'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT } from '@/helpers/tooltip'
import { blendHint, blendOptions } from './blendOptions'
import { STYLE_WORDS, styleFieldWords } from './layerWords'

type Props = {
  path: string
  /** The picture's depth: on a float picture, the blends that would cut its light are greyed. */
  state: Pick<CanvasState, 'depth'>
  layer: Layer
  kind: LayerStyleKind
  style: LayerStyle
}

/** The step each number's slider takes. */
const STEPS: Record<StyleNumber, number> = {
  opacity: 0.01,
  angle: 1,
  distance: 1,
  spread: 0.01,
  size: 1,
}

/**
 * The layer style picked in the Layers panel — Photoshop's « Style de calque », in Details rather
 * than a dialog: what it is and the layer that wears it, then the settings its kind reads, each the
 * `image.setLayerStyle` field of the same name, a slider dragged being one undo step. Its eye is
 * its row's, and Delete or the panel's bin removes it — as an adjustment picked there shows
 * (`LayerAdjustmentDetails`). Shown switched off too: its settings are kept for when it is back.
 */
export function LayerStyleDetails({ path, state, layer, kind, style }: Props) {
  const { t } = useTranslation()
  const set = (fields: Partial<Record<keyof LayerStyle, unknown>>) =>
    act('image.setLayerStyle', { path, layerId: layer.id, style: kind, ...fields }, 'ui')
  const neutral = defaultStyle(kind)
  const scId = `image.style.${kind}`

  const row = (field: StyleField) => {
    const words = styleFieldWords(kind, field)
    const label = t(words.label)
    const hint = t(words.hint)
    const handle = `${scId}.${field}`
    const choice = <V extends string>(value: V, options: readonly V[], prefix: KeyPrefix) => (
      <ChoiceRow<V>
        key={field}
        label={label}
        hint={hint}
        value={value}
        options={options}
        prefix={prefix}
        scId={handle}
        onChange={chosen => set({ [field]: chosen })}
      />
    )
    switch (field) {
      case 'color':
        return (
          <ColorRow
            key={field}
            label={label}
            hint={hint}
            value={colourOf(style.color)}
            scId={handle}
            onChange={color => set({ color })}
          />
        )
      case 'position':
        return choice(style.position, STROKE_POSITIONS, 'layerStyle.positions.')
      case 'source':
        return choice(style.source, GLOW_SOURCES, 'layerStyle.sources.')
      case 'blend':
        return (
          <SelectField<BlendMode>
            key={field}
            label={label}
            hint={HINT_LEFT(blendHint(hint, state))}
            value={style.blend}
            options={blendOptions(state, t)}
            scId={handle}
            onChange={blend => set({ blend })}
          />
        )
      default: {
        const range = styleRange(kind, field)
        return (
          <SliderField
            key={field}
            {...EDIT_GESTURE}
            label={label}
            hint={HINT_LEFT(hint)}
            value={style[field]}
            min={range.min}
            max={range.max}
            step={STEPS[field]}
            scId={handle}
            onChange={value => set({ [field]: value })}
            onReset={resetTo(style[field], neutral[field], value => set({ [field]: value }))}
          />
        )
      }
    }
  }

  return (
    <>
      <PropertySection title={t('imageDetails.style')} scId="image.layerStyle">
        <PropertyRow label={t('imageDetails.kind')}>{t(STYLE_WORDS[kind].label)}</PropertyRow>
        <PropertyRow label={t('imageDetails.layer')}>{layer.name}</PropertyRow>
      </PropertySection>
      <PropertySection
        title={t(STYLE_WORDS[kind].label)}
        description={t(STYLE_WORDS[kind].hint)}
        scId={scId}
      >
        {STYLE_FIELDS[kind].map(row)}
      </PropertySection>
    </>
  )
}
