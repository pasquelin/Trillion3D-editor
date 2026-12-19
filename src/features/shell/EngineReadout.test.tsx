// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import type { FrameVerdict } from 'trillion3d'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Separator } from '@/components/Separator'
import { createPanelsStore, PanelsProvider } from '@pasquelin/panels'
import { FIGURE_CELL, TITLE_BAR_TRIGGER, TONE_TEXT } from '@/components/styles'
import { registerAllActions } from '@/core/actions/catalog'
import { watchFrames } from '@/engine/frameReadout'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { parsedProject } from '@/testing/project-fixtures'
import { NO_BREAK_SPACE as NBSP } from '@shared/i18n/typography'
import { act, fireEvent, render as mount, screen, tipOf } from '@/testing/library-fixtures'
import { EngineReadout } from './EngineReadout'
import { runEntry } from './menuRunner'
import { documentId, useFrontDocument } from './documents'
import { entryLabelKey, menuRows, MENUS } from './menus'

const MEBIBYTE = 1024 * 1024

/** The readout's label: its cells and the dividers between them, inside its trigger. */
const readout = () => document.querySelector<HTMLElement>('[data-sc="header.readout"]')
/** The title-bar select the readout is, which opens its menu. */
const trigger = () => readout()?.closest('button') ?? null
/** What the readout lines up: its cells and the dividers between them, in order. */
const row = () => [...(readout()?.children ?? [])]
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
/** A number with no class of its own: it takes the title bar's ink from the readout. */
const BAR_INK = ''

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

/** The readout under the panels its Engine statistics row reads, as the header holds it. */
const render = (ui: React.ReactElement) =>
  mount(
    <PanelsProvider store={createPanelsStore()} storage={null}>
      {ui}
    </PanelsProvider>,
  )

/** Opens the readout's menu and picks one of its rows by name. */
function choose(name: string) {
  act(() => trigger()?.click())
  act(() => screen.getByRole('menuitemradio', { name }).click())
}

/** Puts the open menu away, as Escape does: a click on its trigger keeps it. */
function shut() {
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  expect(screen.queryByRole('menu')).toBeNull()
}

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
  useProjectStore.setState({ project: null, known: false })
  useFrontDocument.setState({ id: null })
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
    for (const cell of cells()) expect(cell).toHaveClass('tabular-nums')
    expect(figure(fps)?.textContent).toBe('120')
    expect(figure(ms)?.textContent).toBe('7,0')
    expect(figure(ram)?.textContent).toBe('391')
  })

  it('is a title-bar select as the project is: its trigger, its glyph, its chevron, its menu', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 120, { cpu: 4 }, 1000 / 120, 24)
    window200()

    // `TitleBarSelect`'s own trigger, no ceiling: the cells hold their own widths.
    expect(trigger()).toHaveClass(...TITLE_BAR_TRIGGER.split(' '))
    expect(trigger()?.className).not.toMatch(/max-w-/)
    expect(trigger()).toHaveClass('text-tiny text-muted')
    expect(trigger()?.getAttribute('aria-haspopup')).toBe('menu')
    expect(trigger()?.getAttribute('aria-expanded')).toBe('false')
    // The leading glyph, then the label, then the chevron.
    expect(trigger()?.querySelectorAll(':scope > svg')).toHaveLength(2)
    expect(trigger()?.querySelector(':scope > .truncate')?.firstElementChild).toBe(readout())
    // Its name holds what the eye reads (WCAG 2.5.3).
    expect(trigger()).toHaveAccessibleName(
      `Mesures du moteur : 120${NBSP}FPS, 4,0${NBSP}ms, RAM${NBSP}391${NBSP}Mio`,
    )
  })

  it('writes each number and its units in the title bar’s one ink, the number alone a span', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 120, { cpu: 4 }, 1000 / 120, 24)
    window200()

    // The units are bare text: no tint of their own, nothing brighter than the bar.
    const parts = readings().map(reading =>
      [...reading.childNodes].map(part =>
        part instanceof Element ? [part.textContent, part.className] : part.textContent,
      ),
    )
    expect(parts).toEqual([
      [['120', BAR_INK], `${NBSP}FPS`],
      [['4,0', BAR_INK], `${NBSP}ms`],
      [`RAM${NBSP}`, ['391', BAR_INK], `${NBSP}Mio`],
    ])
    expect(readout()?.querySelector('.text-text')).toBeNull()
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

    expect(at60({ cpu: 13 })).toEqual([BAR_INK, BAR_INK, BAR_INK])
    expect(at60({ cpu: 4, gpu: 13.4 })).toEqual([TONE_TEXT.warning, TONE_TEXT.warning, BAR_INK])
    expect(at60({ cpu: 16.6 })).toEqual([TONE_TEXT.warning, TONE_TEXT.warning, BAR_INK])
    expect(at60({ cpu: 4, gpu: 16.8 })).toEqual([TONE_TEXT.danger, TONE_TEXT.danger, BAR_INK])
    // A late interval with light work tints nothing: the rate already says it.
    expect(at60({ cpu: 4 }, 1000 / 30)).toEqual([BAR_INK, BAR_INK, BAR_INK])
    // The same work on a 30 Hz display fits.
    draw(1000 / 30, { cpu: 20 }, 1000 / 30, 6)
    window200()
    expect(tones()).toEqual([BAR_INK, BAR_INK, BAR_INK])
    // A 120 Hz display paced at 60: each image has two refreshes, 10 ms fits.
    draw(1000 / 60, { cpu: 10 }, 1000 / 120, 6, 2)
    window200()
    expect(tones()).toEqual([BAR_INK, BAR_INK, BAR_INK])
    // 16,66 ms reads « 16,7 », past 16,67 once rounded: the tint reads the work itself.
    expect(at60({ cpu: 16.66 })).toEqual([TONE_TEXT.warning, TONE_TEXT.warning, BAR_INK])
  })

  it('reads the rate of the last image, and its menu reads the mean over the window, and back', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 60, { cpu: 5 }, 1000 / 60, 11)
    draw(1000 / 30, { cpu: 11 }, 1000 / 60)
    window200()
    const rate = () => figure(readings()[0])?.textContent
    const ms = () => figure(readings()[1])?.textContent
    const hint = () => tipOf(trigger())
    /** The two rows of the rate, as the open menu ticks them. */
    const ticks = () => {
      act(() => trigger()?.click())
      const rows = screen
        .getAllByRole('menuitemradio')
        .map(one => [one.textContent, one.getAttribute('aria-checked')])
      shut()
      return rows
    }

    expect(rate()).toBe('30')
    // The ms is the mean work whatever the rate reads: (11 × 5 + 11) / 12.
    expect(ms()).toBe('5,5')
    expect(ticks()).toEqual([
      ['FPS par image', 'true'],
      ['FPS moyen sur 0,2 s', 'false'],
    ])
    expect(hint()).toMatch(/le temps que prend une image à se faire/)
    // A click opens the menu; it switches nothing by itself.
    expect(trigger()?.hasAttribute('aria-pressed')).toBe(false)

    choose('FPS moyen sur 0,2 s')
    // Twelve images in 216,7 ms.
    expect(rate()).toBe('55')
    expect(ms()).toBe('5,5')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(ticks()).toEqual([
      ['FPS par image', 'false'],
      ['FPS moyen sur 0,2 s', 'true'],
    ])

    choose('FPS par image')
    expect(rate()).toBe('30')
  })

  it('shows the memory alone at rest, with no divider', () => {
    world()
    render(<EngineReadout />)
    window200()

    expect(kinds()).toEqual(['cell'])
    expect(texts()).toEqual([`RAM${NBSP}391${NBSP}Mio`])
    expect(tipOf(trigger())).toMatch(/au repos/)
  })

  it('keeps its menu at rest, the memory alone in sight', () => {
    world()
    render(<EngineReadout />)
    window200()
    act(() => trigger()?.click())

    expect(trigger()?.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getAllByRole('menuitemradio').map(one => one.textContent)).toEqual([
      'FPS par image',
      'FPS moyen sur 0,2 s',
    ])
    expect(screen.getByRole('menuitemcheckbox', { name: /Statistiques du moteur/ })).toBeTruthy()
    expect(texts()).toEqual([`RAM${NBSP}391${NBSP}Mio`])
    expect(trigger()).toHaveAccessibleName(`Mesures du moteur : RAM${NBSP}391${NBSP}Mio`)
  })

  it('ticks its statistics row again while open, whoever switches them', () => {
    world()
    render(<EngineReadout />)
    window200()
    act(() => trigger()?.click())
    const stats = () => screen.getByRole('menuitemcheckbox', { name: /Statistiques du moteur/ })
    expect(stats().getAttribute('aria-checked')).toBe('false')

    // An agent's call, the menu still open.
    act(() => useEditorStore.setState({ engineStats: true }))
    expect(stats().getAttribute('aria-checked')).toBe('true')
    act(() => useEditorStore.setState({ engineStats: false }))
    expect(stats().getAttribute('aria-checked')).toBe('false')
  })

  it('offers Window › Show › Engine statistics, the menu bar’s very row, after a divider', () => {
    world()
    render(<EngineReadout />)
    window200()

    // Opening the menu switches nothing.
    act(() => trigger()?.click())
    expect(useEditorStore.getState().engineStats).toBe(false)
    const menu = screen.getByRole('menu')
    const stats = screen.getByRole('menuitemcheckbox', { name: /Statistiques du moteur/ })
    expect(stats.getAttribute('aria-checked')).toBe('false')
    // Two radios, the divider, then the toggle: nothing else.
    const items = [...menu.querySelectorAll('[role^="menuitem"], [aria-hidden="true"].bg-border')]
    expect(items.map(one => one.getAttribute('role') ?? '│')).toEqual([
      'menuitemradio',
      'menuitemradio',
      '│',
      'menuitemcheckbox',
    ])

    act(() => stats.click())
    expect(useEditorStore.getState().engineStats).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()

    // The menu bar's entry is the same switch: it reads the state the readout's row set.
    const entry = MENUS.flatMap(menuRows).find(
      row => row.type === 'toggle' && entryLabelKey(row) === 'menus.items.stats',
    )
    if (!entry) throw new Error('No Engine statistics row')
    act(() => runEntry(entry))
    expect(useEditorStore.getState().engineStats).toBe(false)
    act(() => trigger()?.click())
    act(() => screen.getByRole('menuitemcheckbox', { name: /Statistiques du moteur/ }).click())
    expect(useEditorStore.getState().engineStats).toBe(true)
  })

  /** The menu's rows and its divider, in order, by role: `│` for the divider. */
  const menuItems = () =>
    [
      ...screen
        .getByRole('menu')
        .querySelectorAll('[role^="menuitem"], [aria-hidden="true"].bg-border'),
    ].map(one => one.getAttribute('role') ?? '│')

  it('offers its statistics row only where the menu bar offers it, its divider with it', () => {
    world()
    render(<EngineReadout />)
    window200()
    // The project switches the stats module off: Window › Show has no Engine statistics.
    act(() => useProjectStore.setState({ project: parsedProject({ stats: false }), known: true }))
    act(() => trigger()?.click())
    expect(menuItems()).toEqual(['menuitemradio', 'menuitemradio'])
    act(() => trigger()?.click())

    // A material in front: the Show submenu acts on a scene, and is not offered.
    act(() => {
      useProjectStore.setState({ project: parsedProject() })
      useFrontDocument.setState({ id: documentId('material', 'Materials/a.material.json') })
    })
    act(() => trigger()?.click())
    expect(menuItems()).toEqual(['menuitemradio', 'menuitemradio'])
    act(() => trigger()?.click())

    act(() => useFrontDocument.setState({ id: documentId('level', 'Scenes/Main.scene.json') }))
    act(() => trigger()?.click())
    expect(menuItems()).toEqual(['menuitemradio', 'menuitemradio', '│', 'menuitemcheckbox'])
  })

  it('keeps its menu open as the scene comes to rest, with no memory to read', () => {
    Reflect.deleteProperty(performance, 'memory')
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 60, { cpu: 5 }, 1000 / 60, 12)
    window200()
    act(() => trigger()?.click())
    expect(screen.getByRole('menu')).toBeTruthy()

    // No image in the next window, and no memory: nothing to read, the menu kept.
    window200()
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(texts()).toEqual([])
    expect(trigger()).toHaveAccessibleName('Mesures du moteur, au repos')
    shut()
    expect(tipOf(trigger())).toMatch(/au repos/)
  })

  it('says in its tooltip which rate it reads', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 60, { cpu: 5 }, 1000 / 60, 12)
    window200()
    expect(tipOf(trigger())).toContain('Les FPS de la dernière image dessinée')

    choose('FPS moyen sur 0,2 s')
    expect(tipOf(trigger())).toContain('Les FPS moyens des images dessinées')
    expect(tipOf(trigger())).not.toContain('Les FPS de la dernière image dessinée')
  })

  it('draws its three rows alike: no glyph on one alone', () => {
    world()
    render(<EngineReadout />)
    window200()
    act(() => trigger()?.click())
    // The two rows unticked, the mean and the statistics, side by side.
    const mean = screen.getByRole('menuitemradio', { name: 'FPS moyen sur 0,2 s' })
    const stats = screen.getByRole('menuitemcheckbox', { name: /Statistiques du moteur/ })
    expect(stats.querySelectorAll('svg')).toHaveLength(mean.querySelectorAll('svg').length)
  })
})
