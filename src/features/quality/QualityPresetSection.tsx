import type { TFunction } from 'i18next'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { greyed, tipOf } from '@/components/fieldDisabled'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { SelectField } from '@/components/SelectField'
import { runAction } from '@/core/actions/registry'
import type { QualityState } from '@/engine/engineSettings'
import { presetChange } from '@/features/engine/quality'
import type { Scope } from '@/features/settings/sections'
import { choicesOf } from '@/features/shell/unionChoices'
import { formatDecimal } from '@/helpers/format'
import { HINT_LEFT } from '@/helpers/tooltip'
import { choseText } from './qualityReading'
import type { QualitySection } from './qualitySection'

const SCOPES: readonly Scope[] = ['project', 'level']

/** The benchmark's indices, whole: their decimals are noise between two runs. */
const INDEX = { digits: 0 }

function measuredText(
  hardware: QualityState['hardware'],
  chose: string,
  language: string,
  t: TFunction,
): string {
  if (!hardware?.gpuIndex) return t('quality.measuredNone')
  const gpu = formatDecimal(hardware.gpuIndex, language, INDEX)
  if (!hardware.cpuIndex) return t('quality.measuredGpu', { gpu, chose })
  return t('quality.measured', {
    gpu,
    cpu: formatDecimal(hardware.cpuIndex, language, INDEX),
    chose,
  })
}

/** What the engine reads once a group differs from the preset; never one to choose. */
const CUSTOM = 'custom'

type Props = {
  section: QualitySection
  scope: Scope
  onScope: (scope: Scope) => void
  levelOpen: boolean
}

/**
 * Where the settings are written, the preset, and the GPU measure: what it found, and what it
 * chose for each group.
 */
export function QualityPresetSection({ section, scope, onScope, levelOpen }: Props) {
  const { t } = useTranslation()
  const { schema, quality, live, words } = section
  const [measuring, setMeasuring] = useState(false)
  const scopes = choicesOf(SCOPES, 'quality.scope_', t)
  const presets = choicesOf(schema.quality.presets, 'quality.preset_', t)
  const custom = live?.preset === CUSTOM
  const preset = custom ? CUSTOM : (quality.preset ?? 'auto')
  const level = (name: string) => t(`quality.level_${name}`)
  const group = (name: string) => t(`quality.group_${name}`)
  const chose = choseText(live?.hardware ?? null, level, group, words)
  // The measure runs in a view (`engine.benchmark`), which only an open scene has.
  const refused = measuring || !live
  const measureTip = tipOf(t('quality.benchmarkHint'), live ? undefined : t('quality.needs.scene'))

  const measure = async () => {
    setMeasuring(true)
    try {
      await runAction('engine.benchmark', { scope })
    } finally {
      setMeasuring(false)
    }
  }

  return (
    <PropertySection title={t('quality.presetSection')} scId="quality.preset">
      <SelectField
        label={t('quality.preset')}
        value={preset}
        options={
          custom
            ? [
                ...presets.options,
                { value: CUSTOM, label: t('quality.preset_custom'), disabled: true },
              ]
            : presets.options
        }
        hint={HINT_LEFT(`${t('quality.presetHint')} ${presets.hintOf(preset)}`)}
        scId="quality.presetValue"
        onChange={next => section.set(presetChange(schema.quality.groups, next))}
      />
      {/* No scene, no second place to write into: the row waits, a list has no tooltip per entry. */}
      <SelectField<Scope>
        label={t('quality.scope')}
        value={scope}
        options={scopes.options}
        hint={tipOf(
          `${t('quality.scopeHint')} ${scopes.hintOf(scope)}`,
          levelOpen ? undefined : t('quality.needs.scene'),
        )}
        disabled={!levelOpen}
        scId="quality.scope"
        onChange={onScope}
      />
      <PropertyLine label={t('quality.benchmark')} root="div" hint={measureTip}>
        {/* `aria-disabled` and not `disabled`, which would take the tooltip away with the pointer. */}
        <Button
          {...greyed(refused, measureTip)}
          onClick={() => {
            if (!refused) void measure()
          }}
        >
          {t(measuring ? 'quality.measuring' : 'quality.measure')}
        </Button>
      </PropertyLine>
      {live && (
        <div {...HINT_LEFT(t('quality.measuredHint'))}>
          <QuietNote>{measuredText(live.hardware, chose, words.language, t)}</QuietNote>
        </div>
      )}
    </PropertySection>
  )
}
