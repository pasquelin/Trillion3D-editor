import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { SliderField } from '@/components/SliderField'
import { HINT_LEFT } from '@/helpers/tooltip'
import { BRUSH, useLandscapeStore } from './landscapeStore'
import { setBrush } from './worldLayers'

/**
 * The brush of the lit tool, AI Desktop Studio's three sliders (`WorldToolsBrushes.tsx`) split in
 * two: how hard the tool works (« Réglages de l'outil ») apart from the shape it works under
 * (« Pinceau »). The tool buttons themselves are the viewport column's; `children`
 * are what a tool adds to its own settings.
 */
export function WorldToolsBrushes({
  children,
  brush,
  sized = true,
  faded = true,
}: {
  children?: ReactNode
  /** What a brush adds to its shape: its type, falloff profile, clay brush. */
  brush?: ReactNode
  /** Whether the brush has a radius and a falloff: the component brush has neither. */
  sized?: boolean
  faded?: boolean
}) {
  const { t } = useTranslation()
  const amount = useLandscapeStore(state => state.sculptAmount)
  const falloff = useLandscapeStore(state => state.sculptFalloff)
  const radius = useLandscapeStore(state => state.sculptRadius)

  return (
    <>
      <PropertySection title={t('world.toolSettings')} scId="world.toolSettings">
        <SliderField
          label={t('world.amount')}
          hint={HINT_LEFT(t('world.amountHint'))}
          scId="world.amount"
          value={amount}
          min={BRUSH.amount.min}
          max={BRUSH.amount.max}
          step={BRUSH.amount.step}
          onChange={value => setBrush({ strength: value })}
          onReset={() => setBrush({ strength: BRUSH.amount.value })}
        />
        {children}
      </PropertySection>
      <PropertySection title={t('world.brush')} scId="world.brush">
        {sized ? (
          <SliderField
            label={t('world.radius')}
            hint={HINT_LEFT(t('world.radiusHint'))}
            scId="world.radius"
            value={radius}
            min={BRUSH.radius.min}
            max={BRUSH.radius.max}
            step={BRUSH.radius.step}
            onChange={value => setBrush({ radius: value })}
            onReset={() => setBrush({ radius: BRUSH.radius.value })}
          />
        ) : null}
        {faded ? (
          <SliderField
            label={t('world.falloff')}
            hint={HINT_LEFT(t('world.falloffHint'))}
            scId="world.falloff"
            value={falloff}
            min={BRUSH.falloff.min}
            max={BRUSH.falloff.max}
            step={BRUSH.falloff.step}
            onChange={value => setBrush({ falloff: value })}
            onReset={() => setBrush({ falloff: BRUSH.falloff.value })}
          />
        ) : null}
        {brush}
      </PropertySection>
    </>
  )
}
