import { useTranslation } from 'react-i18next'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import {
  minResolutionPercent,
  minResolutionScale,
  modeOfScale,
  storedResolution,
} from '@/features/engine/quality'
import { choicesOf } from '@/components/unionChoices'
import { formatPercent } from '@/helpers/format'
import { useWriteOnRelease } from '@/hooks/useWriteOnRelease'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { QualitySection } from './qualitySection'
import { STANDARD_MODE } from './qualityWords'

/** The scale row counts in percent of the display per axis: a screen percentage. */
const PERCENT = 100

/** The Mode row's choice while a scale that is no mode's share stands over the mode: shown, never
 *  stored. */
const CUSTOM = 'custom'

/**
 * The size the image is drawn at: a mode with its share of the display, a scale of one's own, the
 * frame budget's say over it, and the size the last image was actually drawn at.
 */
export function QualityResolutionSection({ section }: { section: QualitySection }) {
  const { t } = useTranslation()
  const { schema, quality, live, levels, words } = section
  const shares = schema.quality.resolutionShares
  // Read as a write stores it: a file written before that rule, a scale on a mode's share, shows
  // that mode.
  const resolution = quality.resolution && storedResolution(shares, quality.resolution)
  // The engine's own, made dynamic or not, is the first row's; it reads no scale
  // (`engineResolution`), and a scale asked on it leaves it for the native mode (`nextQuality`).
  const asked = resolution && !resolution.standard ? resolution : undefined
  const mode = asked?.mode ?? STANDARD_MODE
  const scales: Readonly<Record<string, number>> | null = levels?.resolution ?? null
  const modes = choicesOf([STANDARD_MODE, ...schema.quality.resolutionModes], 'quality.mode_', t)
  // The scale shown: the one asked, else the mode's own, else what the engine drew last.
  const scale = Math.max(
    minResolutionScale(shares),
    asked?.scale ?? scales?.[mode] ?? live?.renderScale ?? 1,
  )
  const shown = Math.round(scale * PERCENT)
  const shareLabel = (label: string, share: number) =>
    t('quality.modeOption', { mode: label, percent: formatPercent(share, words.language) })
  const options = modes.options.map(option => {
    const share = scales?.[option.value]
    return share === undefined ? option : { ...option, label: shareLabel(option.label, share) }
  })
  // A drag is one write, at its end: each write is a settings file and an undo step. The value
  // dragged to holds until the settings it was dragged over change, so the handle never jumps
  // back while the write lands.
  const scaled = useWriteOnRelease(
    shown,
    percent => section.set({ resolution: { scale: percent / PERCENT } }),
    JSON.stringify(resolution ?? null),
  )
  // The mode the scale row's percent is — the one held while a drag's write lands, which the
  // write stores as that mode when it is one's share (`storedResolution`). A scale that is no
  // mode's share replaces it: the row says so, with that very percent.
  const held =
    asked?.scale === undefined && scaled.value === shown
      ? mode
      : modeOfScale(shares, scaled.value / PERCENT)
  const [choices, choiceHint] =
    held === undefined
      ? [
          [
            ...options,
            { value: CUSTOM, label: shareLabel(t('quality.modeCustom'), scaled.value / PERCENT) },
          ],
          t('quality.modeCustomHint', {
            mode: modes.options.find(option => option.value === mode)?.label ?? mode,
          }),
        ]
      : [options, modes.hintOf(held)]

  const size = live?.renderSize
  const display = live?.display

  return (
    <PropertySection title={t('quality.resolution')} scId="quality.resolution">
      <SelectField
        label={t('quality.mode')}
        value={held ?? CUSTOM}
        options={choices}
        hint={HINT_LEFT(`${t('quality.modeHint')} ${choiceHint}`)}
        scId="quality.mode"
        // A mode asks its own share: a scale of one's own would hide the change.
        // The engine's own keeps Dynamic, as any other mode does. « Personnalisée » only tells
        // the state: chosen, it asks nothing.
        onChange={next => {
          if (next === CUSTOM) return
          void section.set({
            resolution: next === STANDARD_MODE ? { standard: true } : { mode: next, scale: null },
          })
        }}
      />
      <SliderField
        label={t('quality.scale')}
        {...scaled}
        min={minResolutionPercent(shares)}
        max={PERCENT}
        step={1}
        hint={HINT_LEFT(t('quality.scaleHint'))}
        scId="quality.scale"
        onReset={
          asked?.scale === undefined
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
