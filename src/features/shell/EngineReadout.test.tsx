// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import type { FrameVerdict } from 'trillion3d'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Separator } from '@/components/Separator'
import { FIGURE_CELL, TONE_TEXT } from '@/components/styles'
import { registerAllActions } from '@/core/actions/catalog'
import { watchFrames } from '@/engine/frameReadout'
import { useEditorStore } from '@/stores/editor'
import { NO_BREAK_SPACE as NBSP } from '@shared/i18n/typography'
import { act, render } from '@/testing/library-fixtures'
import { EngineReadout } from './EngineReadout'
import { runEntry } from './menuRunner'
import { entryLabelKey, menuRows, MENUS } from './menus'

const MEBIBYTE = 1024 * 1024

const readout = () => document.querySelector<HTMLElement>('[data-sc="header.readout"]')
/** What the readout lines up: its cells and the dividers between them, in order. */
const row = () => [...(readout()?.firstElementChild?.children ?? [])]
const cells = () => row().filter(one => one.className === FIGURE_CELL.cell)
/** The readings in sight, in order: the rate, the work, the memory. */
const readings = () =>
  cells().map(cell => {
    const reading = cell.querySelector(':scope > :not([aria-hidden])')
    if (reading?.className !== FIGURE_CELL.reading) throw new Error('A cell without its reading')
    return reading
  })
/** A reading's number, the one part of it with a digit. */
const figure = (reading: Element) =>
  [...reading.children].find(part => /\d/.test(part.textContent ?? ''))
/** The hidden value a cell keeps its width for. */
const usual = (cell: Element) => cell.querySelector(':scope > [aria-hidden="true"]')
const texts = () => readings().map(one => one.textContent)

/** The divider the 3D view's toolbars draw between their groups, as they draw it. */
function sharedDivider() {
  const { container, unmount } = render(<Separator />)
  const html = container.innerHTML
  unmount()
  container.remove()
  return html
}
/** The readout's row as kinds: a cell, the shared divider, or anything else. */
const kinds = () => {
  const divider = sharedDivider()
  return row().map(one =>
    one.outerHTML === divider ? '│' : one.className === FIGURE_CELL.cell ? 'cell' : one.outerHTML,
  )
}

type Frame = {
  realDelta: number
  metrics: {
    cpuFrameMs: number
    gpuFrameMs: number | null
    displayRefreshMs: number
    cadenceTicks: number
    frameHeld: boolean
    frameVerdict: FrameVerdict
  }
}

/** The engine's verdicts the readout reads, as it names them. */
const ENGINE = {
  SHOWN_FRAME_VERDICTS: new Set<FrameVerdict>(['drawn']),
  HELD_EMPTY_VERDICTS: new Set<FrameVerdict>(),
}

/** An image's work: the engine's CPU time, and the device's when it is timed. */
type Work = { cpu: number; gpu?: number | null }

/** A world whose drawn images the test spaces and costs by hand. */
function world() {
  let hook: ((frame: Frame) => void) | null = null
  // `as`: only `onFrame` of the world is read, and only `realDelta` and `metrics` of its frame.
  const fake = {
    onFrame(next: (frame: Frame) => void) {
      hook = next
      return () => {
        hook = null
      }
    },
  } as unknown as Parameters<typeof watchFrames>[0]
  stops.push(watchFrames(fake, ENGINE))
  return (intervalMs: number, work: Work, refreshMs = 1000 / 120, times = 1, cadenceTicks = 1) => {
    for (let at = 0; at < times; at++)
      hook?.({
        realDelta: intervalMs / 1000,
        metrics: {
          cpuFrameMs: work.cpu,
          gpuFrameMs: work.gpu ?? null,
          displayRefreshMs: refreshMs,
          cadenceTicks,
          frameHeld: false,
          frameVerdict: 'drawn',
        },
      })
  }
}

const stops: (() => void)[] = []

/** One window of the readout goes by. */
const window200 = () => act(() => void vi.advanceTimersByTime(200))

const holdHeap = (bytes: number) =>
  Object.defineProperty(performance, 'memory', {
    value: { usedJSHeapSize: bytes },
    configurable: true,
  })

beforeAll(() => registerAllActions())

beforeEach(() => {
  vi.useFakeTimers()
  holdHeap(391 * MEBIBYTE)
  useEditorStore.setState({ engineStats: false })
})

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  vi.useRealTimers()
  Reflect.deleteProperty(performance, 'memory')
})

describe('the header’s readout of the engine', () => {
  it('reads « 120 FPS │ 7,0 ms │ RAM 391 Mio », three cells parted by the toolbars’ divider', () => {
    const draw = world()
    render(<EngineReadout />)
    // The device's 7 ms over the CPU's 4: the image takes the longer of the two to make.
    draw(1000 / 120, { cpu: 4, gpu: 7 }, 1000 / 120, 24)
    window200()

    expect(kinds()).toEqual(['cell', '│', 'cell', '│', 'cell'])
    expect(texts()).toEqual([`120${NBSP}FPS`, `7,0${NBSP}ms`, `RAM${NBSP}391${NBSP}Mio`])
    expect(readout()?.textContent).not.toContain('·')
    const [fps, ms, ram] = readings()
    expect(readout()?.className).toContain('tabular-nums')
    expect(figure(fps)?.textContent).toBe('120')
    expect(figure(ms)?.textContent).toBe('7,0')
    expect(figure(ram)?.textContent).toBe('391')
  })

  it('writes each unit in the secondary tint, never its number', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 120, { cpu: 4 }, 1000 / 120, 24)
    window200()

    const parts = readings().map(reading =>
      [...reading.children].map(part => [part.textContent, part.className]),
    )
    expect(parts).toEqual([
      [
        ['120', 'text-text'],
        ['FPS', TONE_TEXT.muted],
      ],
      [
        ['4,0', 'text-text'],
        ['ms', TONE_TEXT.muted],
      ],
      [
        ['RAM', TONE_TEXT.muted],
        ['391', 'text-text'],
        ['Mio', TONE_TEXT.muted],
      ],
    ])
  })

  it('reads the CPU’s time while the device is not timed, or while it is the longer', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 60, { cpu: 6.2 }, 1000 / 60, 12)
    window200()
    expect(figure(readings()[1])?.textContent).toBe('6,2')

    draw(1000 / 60, { cpu: 9, gpu: 3 }, 1000 / 60, 12)
    window200()
    expect(figure(readings()[1])?.textContent).toBe('9,0')
  })

  it('keeps each cell as wide as its usual reading, its spare room before it', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 120, { cpu: 4 }, 1000 / 120, 24)
    window200()
    const widths = () => cells().map(cell => [usual(cell)?.textContent, usual(cell)?.className])
    const three = widths()
    draw(1000 / 90, { cpu: 4 }, 1000 / 120, 18)
    window200()

    expect(figure(readings()[0])?.textContent).toBe('90')
    expect(widths()).toEqual(three)
    // Sized for three digits, « 99,9 » and three digits, written as the reading is.
    expect(three).toEqual([
      [`100${NBSP}FPS`, FIGURE_CELL.usual],
      [`99,9${NBSP}ms`, FIGURE_CELL.usual],
      [`RAM${NBSP}100${NBSP}Mio`, FIGURE_CELL.usual],
    ])
    // The hidden value and the reading share one grid area, set against its end: the cell takes
    // the wider of the two, and the spare room falls at its start, against the divider before it.
    expect(FIGURE_CELL.cell.split(' ')).toEqual(
      expect.arrayContaining(['inline-grid', 'justify-items-end', 'whitespace-nowrap']),
    )
    expect(FIGURE_CELL.usual.split(' ')).toEqual(
      expect.arrayContaining(['invisible', 'col-start-1', 'row-start-1']),
    )
    expect(FIGURE_CELL.reading.split(' ')).toEqual(
      expect.arrayContaining(['col-start-1', 'row-start-1']),
    )
  })

  it('writes a work past 99,9 ms whole in its cell, which widens for it', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(250, { cpu: 30, gpu: 180.4 }, 1000 / 60, 2)
    window200()

    expect(texts()).toEqual([`4${NBSP}FPS`, `180,4${NBSP}ms`, `RAM${NBSP}391${NBSP}Mio`])
    expect(usual(cells()[1])?.textContent).toBe(`99,9${NBSP}ms`)
  })

  it('tints the rate and the ms together by the work against the refresh, never the memory', () => {
    const draw = world()
    render(<EngineReadout />)
    const tones = () => readings().map(one => figure(one)?.className)
    // 60 Hz: an image has 16,7 ms; four fifths of it are 13,3 ms.
    const at60 = (work: Work, intervalMs = 1000 / 60) => {
      draw(intervalMs, work, 1000 / 60, 6)
      window200()
      return tones()
    }

    expect(at60({ cpu: 13 })).toEqual(['text-text', 'text-text', 'text-text'])
    expect(at60({ cpu: 4, gpu: 13.4 })).toEqual([TONE_TEXT.warning, TONE_TEXT.warning, 'text-text'])
    expect(at60({ cpu: 16.6 })).toEqual([TONE_TEXT.warning, TONE_TEXT.warning, 'text-text'])
    expect(at60({ cpu: 4, gpu: 16.8 })).toEqual([TONE_TEXT.danger, TONE_TEXT.danger, 'text-text'])
    // A late interval with light work tints nothing: the rate already says it.
    expect(at60({ cpu: 4 }, 1000 / 30)).toEqual(['text-text', 'text-text', 'text-text'])
    // The same work on a 30 Hz display fits.
    draw(1000 / 30, { cpu: 20 }, 1000 / 30, 6)
    window200()
    expect(tones()).toEqual(['text-text', 'text-text', 'text-text'])
    // A 120 Hz display paced at 60: each image has two refreshes, 10 ms fits.
    draw(1000 / 60, { cpu: 10 }, 1000 / 120, 6, 2)
    window200()
    expect(tones()).toEqual(['text-text', 'text-text', 'text-text'])
    // 16,66 ms reads « 16,7 », past 16,67 once rounded: the tint reads the work itself.
    expect(at60({ cpu: 16.66 })).toEqual([TONE_TEXT.warning, TONE_TEXT.warning, 'text-text'])
  })

  it('reads the rate of the last image, and a click reads its mean over the window, and back', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 60, { cpu: 5 }, 1000 / 60, 11)
    draw(1000 / 30, { cpu: 11 }, 1000 / 60)
    window200()
    const rate = () => figure(readings()[0])?.textContent
    const ms = () => figure(readings()[1])?.textContent
    const hint = () => readout()?.getAttribute('data-tooltip-content') ?? ''

    expect(rate()).toBe('30')
    // The ms is the mean work whatever the rate reads: (11 × 5 + 11) / 12.
    expect(ms()).toBe('5,5')
    expect(readout()?.getAttribute('aria-pressed')).toBe('false')
    expect(hint()).toMatch(/dernière image, un clic pour changer/)
    expect(hint()).toMatch(/le temps que prend une image à se faire/)

    act(() => readout()?.click())
    // Twelve images in 216,7 ms.
    expect(rate()).toBe('55')
    expect(ms()).toBe('5,5')
    expect(readout()?.getAttribute('aria-pressed')).toBe('true')
    expect(hint()).toMatch(/moyen sur 0,2\sseconde, un clic pour changer/)

    act(() => readout()?.click())
    expect(rate()).toBe('30')
  })

  it('shows the memory alone at rest, with no divider', () => {
    world()
    render(<EngineReadout />)
    window200()

    expect(kinds()).toEqual(['cell'])
    expect(texts()).toEqual([`RAM${NBSP}391${NBSP}Mio`])
    expect(readout()?.getAttribute('data-tooltip-content')).toMatch(/au repos/)
  })

  // No rate in sight: nothing for a click to change, nor for the tooltip to offer.
  it('is no switch of the rate at rest', () => {
    world()
    render(<EngineReadout />)
    window200()
    act(() => readout()?.click())

    expect(readout()?.hasAttribute('aria-pressed')).toBe(false)
    expect(readout()?.getAttribute('data-tooltip-content')).not.toMatch(/clic/)
    // Nothing to press: not reached by Tab, its tooltip kept.
    expect(readout()?.tagName).toBe('SPAN')
    expect(readout()?.getAttribute('data-tooltip-content')).toMatch(/au repos/)
  })

  it('leaves the engine’s statistics to their entry of Window › Show, which still opens them', () => {
    world()
    render(<EngineReadout />)
    window200()

    act(() => readout()?.click())
    expect(useEditorStore.getState().engineStats).toBe(false)

    const entry = MENUS.flatMap(menuRows).find(
      row => row.type === 'toggle' && entryLabelKey(row) === 'menus.items.stats',
    )
    if (!entry) throw new Error('No Engine statistics row')
    act(() => runEntry(entry))
    expect(useEditorStore.getState().engineStats).toBe(true)
  })
})
