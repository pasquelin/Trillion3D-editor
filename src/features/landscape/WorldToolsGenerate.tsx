import { mdiDiceMultipleOutline } from '@mdi/js'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { ToolButton } from '@/components/ToolButton'
import { runAction } from '@/core/actions/registry'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import type { ReliefLayer } from '@/model/world'
import {
  DEFAULT_RELIEF_NOISE,
  type ReliefNoise,
  type ReliefNoiseKind,
} from '@/shared/domain/reliefNoise'
import { QuietButton } from './QuietButton'

const KINDS: readonly ReliefNoiseKind[] = ['fbm', 'ridged', 'billow']

type NoiseSlider = {
  key: Exclude<keyof ReliefNoise, 'seed' | 'kind'>
  /** Also the row's `scId`. */
  labelKey: string
  hintKey: string
  min: number
  max: number
  step: number
}

/** The noise sliders, with the bounds `terrain.generate` accepts. */
const NOISE: readonly NoiseSlider[] = [
  {
    key: 'scale',
    labelKey: 'world.noiseScale',
    hintKey: 'world.noiseScaleHint',
    min: 1,
    max: 1000,
    step: 1,
  },
  {
    key: 'octaves',
    labelKey: 'world.octaves',
    hintKey: 'world.octavesHint',
    min: 1,
    max: 10,
    step: 1,
  },
  {
    key: 'persistence',
    labelKey: 'world.persistence',
    hintKey: 'world.persistenceHint',
    min: 0,
    max: 1,
    step: 0.01,
  },
  {
    key: 'lacunarity',
    labelKey: 'world.lacunarity',
    hintKey: 'world.lacunarityHint',
    min: 1,
    max: 4,
    step: 0.05,
  },
  { key: 'warp', labelKey: 'world.warp', hintKey: 'world.warpHint', min: 0, max: 1, step: 0.01 },
  {
    key: 'falloff',
    labelKey: 'world.islandFalloff',
    hintKey: 'world.islandFalloffHint',
    min: 0,
    max: 1,
    step: 0.01,
  },
  {
    key: 'terraces',
    labelKey: 'world.terraces',
    hintKey: 'world.terracesHint',
    min: 0,
    max: 64,
    step: 1,
  },
  {
    key: 'erosion',
    labelKey: 'world.erosion',
    hintKey: 'world.erosionHint',
    min: 0,
    max: 10,
    step: 1,
  },
]

/**
 * Procedural relief, an editor addition AI Desktop Studio has no counterpart for: seeded noise
 * written as the armed terrain's new base heightmap (`terrain.generate`), the column's Generate
 * tool. The settings live here until they are generated; what a level keeps is the heightmap.
 */
export function WorldToolsGenerate({ terrain }: { terrain: ReliefLayer }) {
  const { t } = useTranslation()
  const [noise, setNoise] = useState<ReliefNoise>(DEFAULT_RELIEF_NOISE)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<ReliefNoise>) => setNoise(current => ({ ...current, ...patch }))
  const generate = async (input: ReliefNoise): Promise<void> => {
    setBusy(true)
    try {
      await runAction('terrain.generate', { id: terrain.id, ...input })
    } finally {
      setBusy(false)
    }
  }
  const reroll = () => {
    const next = { ...noise, seed: noise.seed + 1 }
    setNoise(next)
    void generate(next)
  }
  const locked = terrain.locked.sculpt || busy

  return (
    <PropertySection title={t('world.generate')} scId="world.generate" defaultOpen>
      <SelectField
        label={t('world.noiseKind')}
        hint={HINT_LEFT(t('world.noiseKindHint'))}
        value={noise.kind}
        options={KINDS.map(kind => ({ value: kind, label: t(`world.noiseKind_${kind}`) }))}
        onChange={(kind: ReliefNoiseKind) => set({ kind })}
        scId="world.noiseKind"
      />
      <NumberField
        label={t('world.seed')}
        hint={HINT_LEFT(t('world.seedHint'))}
        value={noise.seed}
        min={0}
        max={2_147_483_647}
        step={1}
        onChange={seed => set({ seed })}
        scId="world.noiseSeed"
        actions={
          <ToolButton
            icon={mdiDiceMultipleOutline}
            label={t('world.reroll')}
            description={
              terrain.locked.sculpt
                ? t('world.generateReliefLocked')
                : t(busy ? 'world.generateReliefBusy' : 'world.rerollHint')
            }
            tooltip={TIP_LEFT}
            disabled={locked}
            onClick={reroll}
          />
        }
      />
      {NOISE.map(({ key, labelKey, hintKey, min, max, step }) => (
        <SliderField
          key={key}
          label={t(labelKey)}
          hint={HINT_LEFT(t(hintKey))}
          value={noise[key]}
          min={min}
          max={max}
          step={step}
          onChange={value => set({ [key]: value })}
          onReset={() => set({ [key]: DEFAULT_RELIEF_NOISE[key] })}
          scId={labelKey}
        />
      ))}
      <div className="flex justify-end">
        <QuietButton
          variant="primary"
          hint={t('world.generateReliefHint')}
          why={terrain.locked.sculpt ? t('world.generateReliefLocked') : null}
          idle={busy}
          onClick={() => void generate(noise)}
        >
          {t('world.generateRelief')}
        </QuietButton>
      </div>
    </PropertySection>
  )
}
