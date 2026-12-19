import { mdiSpeedometer } from '@mdi/js'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type MenuRowSpec, renderMenuRows } from '@/components/menuRows'
import { Separator } from '@/components/Separator'
import { FIGURE_CELL, TONE_TEXT } from '@/components/styles'
import { TitleBarSelect } from '@/components/TitleBarSelect'
import { UiIcon } from '@/components/UiIcon'
import { type ImagePace, useFrameReadout } from '@/engine/frameReadout'
import { formatDecimal } from '@/helpers/format'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { useByteParts } from '@/hooks/useBytes'
import { NO_BREAK_SPACE } from '@shared/i18n/typography'
import { MenuEntryRow, useFollowed } from './MenuBar'
import { entryShown, menuRows, MENUS, type MenuRowEntry } from './menus'
import { usePanelState } from './panels'

/**
 * The images' one tone, which tints their rate and their time alike (`ImagePace`): the title bar's
 * own ink while they keep to the time the engine gives each, the warning while their work comes
 * near its end, the danger once they come late.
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

/** A reading in words, as the eye reads it — the readout's accessible name is made of these. */
const spoken = ({ before, figure, unit }: ReadingProps) =>
  [before, figure, unit].filter(Boolean).join(NO_BREAK_SPACE)

/**
 * A number and its units, « 120 FPS », « RAM 391 Mio », in the title bar's one ink: its muted text
 * is already the bar's darkest step, so there is none left to set the units apart, and the number
 * alone takes a tint, the pace's, when its image is late.
 */
function Reading({ before, figure, unit, tone }: ReadingProps) {
  return (
    <>
      {before && `${before}${NO_BREAK_SPACE}`}
      <span className={tone}>{figure}</span>
      {unit && `${NO_BREAK_SPACE}${unit}`}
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
 * Window › Show › Engine statistics, as the menu bar holds it: the readout's menu offers that very
 * row (`scene.stats`), its words, key, tick and refusal read from the one entry — offered where the
 * bar offers it (`entryShown`). Without its glyph: the two readings beside it have none, and a menu
 * has a glyph on every row or on none.
 */
const STATS_ROW = MENUS.flatMap(menuRows).find(
  row => 'binding' in row && row.binding === 'scene.stats',
)
/** One identity for `useFollowed`, which subscribes again whenever its rows change. */
const STATS_ROWS = STATS_ROW ? [STATS_ROW] : []

/** The statistics row, ticked again while the menu is open, as the menu bar ticks its own. */
function StatsRow({ entry, close }: { entry: MenuRowEntry; close: () => void }) {
  useFollowed(STATS_ROWS)
  return <MenuEntryRow entry={{ ...entry, icon: undefined }} onDone={close} />
}

/**
 * What the engine draws and the page holds, always in sight: « 120 FPS │ 8,3 ms │ RAM 391 Mio »,
 * three cells parted by the toolbars' divider: the images shown a second and the time each stayed
 * on screen, over the last second — the one 1000 over the other —, and the page's memory. Each
 * keeps the width of its usual reading — three digits, « 99,9 », three digits — so nothing moves
 * as its digits change; a larger one widens it while it lasts. At rest — a world draws only when
 * something changed — « Au repos » in place of the two numbers, beside the memory where the page
 * tells it (not Firefox, Safari), its tooltip saying why and the last mean read. The tooltip says the rest of the second: its worst image, the CPU's time,
 * the graphics card's, and the wait left.
 *
 * A title-bar select, as the project beside it: its menu reads the second's mean or its worst
 * image, and switches the engine's statistics, the row of Window › Show.
 */
export function EngineReadout() {
  const { t, i18n } = useTranslation()
  const sizeParts = useByteParts()
  const { fps, ms, worstMs, cpuMs, gpuMs, waitMs, pace, heapBytes, last } = useFrameReadout()
  const [worst, setWorst] = useState(false)
  const panelState = usePanelState()
  const time = worst ? worstMs : ms
  const rate = worst ? (worstMs ? 1000 / worstMs : null) : fps
  const drawn = rate !== null && time !== null
  const stats = STATS_ROW && entryShown(STATS_ROW, panelState) ? STATS_ROW : null
  const decimal = (value: number, digits: number) =>
    formatDecimal(value, i18n.language, { digits, least: digits, grouped: false })
  // A rate below ten to a tenth: 0,4 image a second reads as it is, never as 0 or 1.
  const rateText = (value: number) => decimal(value, value < 9.95 ? 1 : 0)
  const msText = (value: number | null) =>
    value === null ? t('status.readoutUnmeasured') : `${decimal(value, 1)}${NO_BREAK_SPACE}ms`
  const memory = heapBytes === null ? null : sizeParts(heapBytes)
  const tone = pace ? PACE_TONE[pace] : undefined
  const readings = {
    // At rest a word in place of the two numbers: a scene that does not move draws no image, and
    // numbers that vanished would read as a broken measure.
    rest: drawn ? null : { figure: t('status.readoutRest'), unit: '' },
    rate: drawn ? { figure: rateText(rate), unit: t('status.readoutFps'), tone } : null,
    ms: drawn ? { figure: decimal(time, 1), unit: t('status.readoutMs'), tone } : null,
    ram: memory && { before: t('status.readoutRam'), figure: memory.figure, unit: memory.unit },
  }
  const figures = (
    <span data-sc="header.readout" className="inline-flex items-center">
      {readings.rate && readings.ms && (
        <>
          <Cell {...readings.rate} usual={decimal(100, 0)} />
          <Separator />
          <Cell {...readings.ms} usual={decimal(99.9, 1)} />
        </>
      )}
      {readings.rest && <Cell {...readings.rest} usual={readings.rest.figure} />}
      {readings.ram && <Separator />}
      {readings.ram && <Cell {...readings.ram} usual={decimal(100, 0)} />}
    </span>
  )
  const hint = [
    drawn && t('status.readoutFpsHint'),
    // Which of the two readings is in sight, which the number alone does not say.
    drawn && t(worst ? 'status.readoutFrameHint' : 'status.readoutMeanHint'),
    drawn && t('status.readoutMsHint'),
    drawn &&
      t('status.readoutDetail', {
        worst: msText(worstMs),
        cpu: msText(cpuMs),
        gpu: msText(gpuMs),
        wait: msText(waitMs),
      }),
    memory && t('status.readoutRamHint'),
    !drawn && t('status.readoutIdleHint'),
    !drawn &&
      last &&
      t('status.readoutLastHint', { fps: rateText(last.fps), ms: decimal(last.ms, 1) }),
  ]
  /** The two readings, one of them ticked. */
  const mode = (on: boolean, label: string, tip: string): MenuRowSpec => ({
    key: String(on),
    label,
    checked: worst === on,
    tick: 'one-of',
    tip: HINT_RIGHT(tip),
    onSelect: close => {
      close()
      setWorst(on)
    },
  })
  const modes = [
    mode(false, t('status.readoutMean'), t('status.readoutMeanHint')),
    mode(true, t('status.readoutFrame'), t('status.readoutFrameHint')),
  ]

  const spokenAll = [readings.rest, readings.rate, readings.ms, readings.ram]
    .flatMap(one => (one ? [spoken(one)] : []))
    .join(', ')

  return (
    <TitleBarSelect
      leading={<UiIcon path={mdiSpeedometer} size={12} className="shrink-0" />}
      label={figures}
      // The name holds what the eye reads (WCAG 2.5.3): the readings themselves.
      name={t('status.readoutName', { reading: spokenAll })}
      hint={hint.filter(Boolean).join(' ')}
      rowCount={modes.length + (stats ? 1 : 0)}
      rows={close => (
        <>
          {renderMenuRows(modes, close)}
          {stats && (
            <>
              <Separator orientation="horizontal" className="self-center" />
              <StatsRow entry={stats} close={close} />
            </>
          )}
        </>
      )}
    />
  )
}
