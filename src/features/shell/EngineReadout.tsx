import { useState } from 'react'
import { useTranslation } from 'react-i18next'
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

/** A number in its cell, its unit after it: the cell holds a whole number, or one to a tenth. */
function Figure({
  text,
  tenths,
  unit,
  tone,
}: {
  text: string
  tenths: boolean
  unit: string
  tone?: string
}) {
  return (
    <bdi className={tone}>
      <span className={tenths ? FIGURE_CELL.tenths2 : FIGURE_CELL.whole3}>{text}</span>
      {NO_BREAK_SPACE}
      {unit}
    </bdi>
  )
}

/**
 * What the engine draws and the page holds, always in sight: « 120 FPS · 7,0 ms · RAM 391 Mio ».
 * Each number keeps a cell sized for its usual values, so nothing moves as its digits change; a
 * larger one widens it while it lasts, and each « · » stays against the unit before it. The rate
 * is the last image's; a click reads it as the mean of the last window instead, and back. At rest
 * — a world draws only when something changed — the memory alone. The engine's panel of
 * statistics opens from Window › Show › Engine statistics.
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
    <span className="whitespace-nowrap">
      {drawn && (
        <>
          <Figure
            text={decimal(rate, 0)}
            tenths={false}
            unit={t('status.readoutFps')}
            tone={tone}
          />
          {' · '}
          <Figure text={decimal(ms, 1)} tenths unit={t('status.readoutMs')} tone={tone} />
          {memory && ' · '}
        </>
      )}
      {memory && (
        <bdi>
          {t('status.readoutRam')}
          {NO_BREAK_SPACE}
          <span className={FIGURE_CELL.whole3}>{memory.figure}</span>
          {NO_BREAK_SPACE}
          {memory.unit}
        </bdi>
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
