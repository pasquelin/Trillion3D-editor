import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Separator } from '@/components/Separator'
import { FIGURE_CELL, STATUS_BUTTON, TONE_TEXT } from '@/components/styles'
import { type ImagePace, useFrameReadout } from '@/engine/frameReadout'
import { cn } from '@/helpers/cn'
import { formatDecimal } from '@/helpers/format'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import { useByteParts } from '@/hooks/useBytes'
import { NO_BREAK_SPACE } from '@shared/i18n/typography'

/**
 * The frame's one tone, which tints its rate and its ms alike, by its work against the time the
 * engine gives each image (`ImagePace`): the readout's own colour while it fits, the warning near
 * the end, the danger past it. The interval between two images is the rate itself, and says
 * nothing more.
 */
const PACE_TONE: Record<ImagePace, string | undefined> = {
  fits: undefined,
  near: TONE_TEXT.warning,
  late: TONE_TEXT.danger,
}

type ReadingProps = {
  before?: string
  figure: string
  unit: string
  tone?: string
}

/** A number and its units, the units in the secondary tint: « 120 FPS », « RAM 391 Mio ». */
function Reading({ before, figure, unit, tone }: ReadingProps) {
  return (
    <>
      {before && (
        <>
          <span className={TONE_TEXT.muted}>{before}</span>
          {NO_BREAK_SPACE}
        </>
      )}
      <span className={tone ?? 'text-text'}>{figure}</span>
      {NO_BREAK_SPACE}
      <span className={TONE_TEXT.muted}>{unit}</span>
    </>
  )
}

/** A reading in its cell, held as wide as its `usual` figure (`FIGURE_CELL`). */
function Cell({ usual, ...reading }: ReadingProps & { usual: string }) {
  return (
    <span className={FIGURE_CELL.cell}>
      {/* Untinted: a tint changes no width, and the pace would rewrite an unseen class. */}
      <bdi aria-hidden="true" className={FIGURE_CELL.usual}>
        <Reading before={reading.before} figure={usual} unit={reading.unit} />
      </bdi>
      <bdi className={FIGURE_CELL.reading}>
        <Reading {...reading} />
      </bdi>
    </span>
  )
}

/**
 * What the engine draws and the page holds, always in sight: « 120 FPS │ 7,0 ms │ RAM 391 Mio »,
 * three cells parted by the toolbars' divider. Each keeps the width of its usual reading — three
 * digits, « 99,9 », three digits — so nothing moves as its digits change; a larger one widens it
 * while it lasts. The rate is the last image's; a click reads it as the mean of the last window
 * instead, and back. At rest — a world draws only when something changed — the memory alone. The
 * engine's panel of statistics opens from Window › Show › Engine statistics.
 */
export function EngineReadout() {
  const { t, i18n } = useTranslation()
  const sizeParts = useByteParts()
  const { fps, meanFps, ms, pace, heapBytes } = useFrameReadout()
  const [mean, setMean] = useState(false)
  const rate = mean ? meanFps : fps
  const drawn = rate !== null && ms !== null
  if (!drawn && heapBytes === null) return null
  const decimal = (value: number, digits: number) =>
    formatDecimal(value, i18n.language, { digits, least: digits, grouped: false })
  const memory = heapBytes === null ? null : sizeParts(heapBytes)
  const tone = pace ? PACE_TONE[pace] : undefined
  const figures = (
    <span className="inline-flex items-center">
      {drawn && (
        <>
          <Cell
            figure={decimal(rate, 0)}
            usual={decimal(100, 0)}
            unit={t('status.readoutFps')}
            tone={tone}
          />
          <Separator />
          <Cell
            figure={decimal(ms, 1)}
            usual={decimal(99.9, 1)}
            unit={t('status.readoutMs')}
            tone={tone}
          />
          {memory && <Separator />}
        </>
      )}
      {memory && (
        <Cell
          before={t('status.readoutRam')}
          figure={memory.figure}
          usual={decimal(100, 0)}
          unit={memory.unit}
        />
      )}
    </span>
  )
  const hint = [
    drawn && t('status.readoutFpsHint'),
    drawn && t('status.readoutMsHint'),
    memory && t('status.readoutRamHint'),
    drawn
      ? t(mean ? 'status.readoutMeanMode' : 'status.readoutFrameMode')
      : t('status.readoutIdleHint'),
  ]
  const shared = {
    'data-sc': 'header.readout',
    ...HINT_BOTTOM(hint.filter(Boolean).join(' ')),
  }
  // At rest no rate is in sight: nothing to press, so nothing Tab stops on.
  if (!drawn)
    return (
      <span {...shared} className={cn(STATUS_BUTTON, 'me-3 tabular-nums')}>
        {figures}
      </span>
    )
  return (
    <button
      type="button"
      aria-pressed={mean}
      {...shared}
      className={cn(STATUS_BUTTON, 'me-3 cursor-pointer tabular-nums')}
      onClick={() => setMean(on => !on)}
    >
      {figures}
    </button>
  )
}
