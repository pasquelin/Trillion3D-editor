import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { MIN_RESOLUTION_SCALE } from '@/features/engine/quality'
import { choicesOf } from '@/features/shell/unionChoices'
import { formatPercent } from '@/helpers/format'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { QualitySection } from './qualitySection'
import { STANDARD_MODE } from './qualityWords'

/** The scale row counts in percent of the display per axis: a screen percentage. */
const PERCENT = 100

/**
 * The size the image is drawn at: a mode with its share of the display, a scale of one's own, the
 * frame budget's say over it, and the size the last image was actually drawn at.
 */
export function QualityResolutionSection({ section }: { section: QualitySection }) {
  const { t } = useTranslation()
  const { schema, quality, live, levels, words } = section
  const resolution = quality.resolution
  const mode = resolution?.mode ?? STANDARD_MODE
  const scales: Readonly<Record<string, number>> | null = levels?.resolution ?? null
  const modes = choicesOf([STANDARD_MODE, ...schema.quality.resolutionModes], 'quality.mode_', t)
  // The scale shown: the one asked, else the mode's own, else what the engine drew last.
  const scale = resolution?.scale ?? scales?.[mode] ?? live?.renderScale ?? 1
  const shown = Math.round(Math.max(MIN_RESOLUTION_SCALE, scale) * PERCENT)

  // A drag is one write, at its end: each write is a settings file and an undo step. The value
  // dragged to holds until the settings it was dragged over change, so the handle never jumps
  // back while the write lands.
  const drag = useRef<{ percent: number | null } | null>(null)
  const over = JSON.stringify(resolution ?? null)
  const [draft, setDraft] = useState<{ percent: number; over: string } | null>(null)
  const value = draft?.over === over ? draft.percent : shown
  const commit = (percent: number) => {
    setDraft({ percent, over })
    section.set({ resolution: { scale: percent / PERCENT } })
  }

  const size = live?.renderSize
  const display = live?.display

  return (
    <PropertySection title={t('quality.resolution')} scId="quality.resolution">
      <SelectField
        label={t('quality.mode')}
        value={mode}
        options={modes.options.flatMap(option => {
          const share = scales?.[option.value]
          if (share === undefined) return [option]
          // Under the least the engine draws a fixed resolution at, it draws as the mode that asks
          // that least (`drawsResolutionMode`): nothing to choose, unless a project holds it.
          if (share < MIN_RESOLUTION_SCALE && option.value !== mode) return []
          return [
            {
              ...option,
              label: t('quality.modeOption', {
                mode: option.label,
                percent: formatPercent(Math.max(MIN_RESOLUTION_SCALE, share), words.language),
              }),
            },
          ]
        })}
        hint={HINT_LEFT(`${t('quality.modeHint')} ${modes.hintOf(mode)}`)}
        scId="quality.mode"
        // A mode asks its own share: a scale of one's own would hide the change.
        onChange={next =>
          section.set({ resolution: next === STANDARD_MODE ? null : { mode: next, scale: null } })
        }
      />
      <SliderField
        label={t('quality.scale')}
        value={value}
        min={MIN_RESOLUTION_SCALE * PERCENT}
        max={PERCENT}
        step={1}
        hint={HINT_LEFT(t('quality.scaleHint'))}
        scId="quality.scale"
        onChange={percent => {
          if (!drag.current) return commit(percent)
          drag.current.percent = percent
          setDraft({ percent, over })
        }}
        onGestureStart={() => (drag.current = { percent: null })}
        onGestureEnd={() => {
          const percent = drag.current?.percent ?? null
          drag.current = null
          if (percent !== null) commit(percent)
        }}
        onReset={
          resolution?.scale === undefined
            ? undefined
            : () => section.set({ resolution: { scale: null } })
        }
      />
      <ToggleField
        label={t('quality.dynamic')}
        value={resolution?.dynamic ?? false}
        hint={HINT_LEFT(t('quality.dynamicHint'))}
        scId="quality.dynamic"
        onChange={dynamic => section.set({ resolution: { dynamic } })}
      />
      {/* Read, never set: what the frame budget and the scale gave the last image. A line of its
          own rather than `PropertyRow`, which carries no explanation for its name. */}
      <PropertyLine
        label={t('quality.drawn')}
        root="div"
        hint={HINT_LEFT(
          display
            ? t('quality.drawnHint', { width: display.width, height: display.height })
            : t('quality.drawnNoneHint'),
        )}
      >
        <div className="text-text min-w-0 flex-1 truncate">
          {size
            ? t('quality.drawnValue', { width: size.width, height: size.height })
            : t('quality.drawnNone')}
        </div>
      </PropertyLine>
    </PropertySection>
  )
}
