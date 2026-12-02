import type { TFunction } from 'i18next'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { greyed, tipOf } from '@/components/fieldDisabled'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { runAction } from '@/core/actions/registry'
import type { QualityState } from '@/engine/engineSettings'
import { ChoiceRow } from '@/components/rows'
import { presetChange } from '@/features/engine/quality'
import { Scope } from '@/features/settings/scope'
import { formatDecimal } from '@/helpers/format'
import { HINT_LEFT } from '@/helpers/tooltip'
import { choseText } from './qualityReading'
import type { QualitySection } from './qualitySection'

/** The benchmark's indices, whole: their decimals are noise between two runs. */
const INDEX = { digits: 0 }

/**
 * What the measure found; null where nothing true can be said: only `auto` reads the result kept
 * for this GPU, so under a named preset none read does not mean none kept
 * (`docs/fr/ecarts-moteur.md`).
 */
function measuredText(
  { hardware, preset }: QualityState,
  chose: string,
  language: string,
  t: TFunction,
): string | null {
  if (!hardware?.gpuIndex) return preset === 'auto' ? t('quality.measuredNone') : null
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
  /** Why the level's scope cannot be chosen now (`useSceneRefusal`); null when it can. */
  levelRefused: string | null
}

/**
 * Where the settings are written, the preset, and the GPU measure: what it found, and what it
 * chose for each group.
 */
export function QualityPresetSection({ section, scope, onScope, levelRefused }: Props) {
  const { t } = useTranslation()
  const { schema, quality, live, words } = section
  const [measuring, setMeasuring] = useState(false)
  const custom = live?.preset === CUSTOM
  const preset = custom ? CUSTOM : (quality.preset ?? 'auto')
  const level = (name: string) => t(`quality.level_${name}`)
  const group = (name: string) => t(`quality.group_${name}`)
  const chose = choseText(live?.hardware ?? null, level, group, words)
  // The measure runs in a view (`engine.benchmark`), which only an open scene has.
  const refused = measuring || !live
  const measureTip = tipOf(t('quality.benchmarkHint'), live ? undefined : t('quality.needs.scene'))
  const measured = live && measuredText(live, chose, words.language, t)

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
      <ChoiceRow
        explained
        label={t('quality.preset')}
        hint={t('quality.presetHint')}
        value={preset}
        options={
          custom && !schema.quality.presets.includes(CUSTOM)
            ? [...schema.quality.presets, CUSTOM]
            : schema.quality.presets
        }
        waiting={[CUSTOM]}
        prefix="quality.preset_"
        scId="quality.presetValue"
        onChange={next => section.set(presetChange(schema.quality.groups, next))}
      />
      {/* No scene to write into — none open, or a sequence's stage in front —: the row waits. */}
      <ChoiceRow<Scope>
        explained
        label={t('quality.scope')}
        hint={t('quality.scopeHint')}
        value={scope}
        options={Scope.options}
        prefix="quality.scope_"
        blocked={levelRefused ?? undefined}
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
      {measured && (
        <div {...HINT_LEFT(t('quality.measuredHint'))}>
          <QuietNote>{measured}</QuietNote>
        </div>
      )}
    </PropertySection>
  )
}
