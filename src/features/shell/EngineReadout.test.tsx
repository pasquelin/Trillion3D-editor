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
    gpuPassMs: { frame: number } | null
    displayRefreshMs: number
    cadenceTicks: number
    frameHeld: boolean
    frameVerdict: FrameVerdict
  }
}

/** The engine's verdicts the readout reads, as it names them. */
const ENGINE = {
  SHOWN_FRAME_VERDICTS: new Set<FrameVerdict>(['drawn']),
  HELD_FRAME_VERDICTS: new Set<FrameVerdict>(),
}

/** An image's work: the engine's CPU time, and the device's when it is timed. */
type Work = { cpu: number; gpu?: number | null }

/**
 * A world whose images the test spaces and costs by hand: each frame begins `intervalMs` after
 * the one before on the page's clock, which the fake timers move, the readout's reads with it.
 * `rest` is a frame of a still scene, from which the next image's time on screen starts.
 */
function world() {
  let hook: ((frame: Frame) => void) | null = null
  let image = 0
  // `as`: only `onFrame` of the world is read, and only `realDelta` and `metrics` of its frame.
  const fake = {
    onFrame(next: (frame: Frame) => void) {
      hook = next
      return () => {
        hook = null
      }
    },
  } as unknown as Parameters<typeof watchFrames>[0]
  stops.push(watchFrames(fake, ENGINE, () => performance.now()))
  const frame = (intervalMs: number, metrics: Partial<Frame['metrics']>) => {
    act(() => void vi.advanceTimersByTime(intervalMs))
    hook?.({
      realDelta: intervalMs / 1000,
      metrics: {
        cpuFrameMs: 4,
        gpuFrameMs: null,
        gpuPassMs: null,
        displayRefreshMs: 1000 / 60,
        cadenceTicks: 1,
        frameHeld: false,
        frameVerdict: 'drawn',
        ...metrics,
      },
    })
  }
  const draw = (
    intervalMs: number,
    work: Work,
    refreshMs = 1000 / 120,
    times = 1,
    cadenceTicks = 1,
  ) => {
    for (let at = 0; at < times; at++) {
      const timed = work.gpu != null
      frame(intervalMs, {
        cpuFrameMs: work.cpu,
        gpuFrameMs: work.gpu ?? null,
        gpuPassMs: timed ? { frame: (image += 1) } : null,
        displayRefreshMs: refreshMs,
        cadenceTicks,
      })
    }
  }
  return Object.assign(draw, {
    rest: () => frame(1000 / 60, { frameVerdict: 'still', frameHeld: true }),
  })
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

/** The readout reads its last second again, a quarter of a second on. */
const nextRead = () => act(() => void vi.advanceTimersByTime(250))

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
  it('reads « 120 FPS │ 8,3 ms │ RAM 391 Mio », three cells parted by the toolbars’ divider', () => {
    const draw = world()
    render(<EngineReadout />)
    // 24 images after the first, each 8,3 ms on screen: the work, 4 and 7 ms, is not the image's time.
    draw(1000 / 120, { cpu: 4, gpu: 7 }, 1000 / 120, 25)
    nextRead()

    expect(kinds()).toEqual(['cell', '│', 'cell', '│', 'cell'])
    expect(texts()).toEqual([`120${NBSP}FPS`, `8,3${NBSP}ms`, `RAM${NBSP}391${NBSP}Mio`])
    expect(readout()?.textContent).not.toContain('·')
    const [fps, ms, ram] = readings()
    for (const cell of cells()) expect(cell).toHaveClass('tabular-nums')
    expect(figure(fps)?.textContent).toBe('120')
    expect(figure(ms)?.textContent).toBe('8,3')
    expect(figure(ram)?.textContent).toBe('391')
  })

  it('is a title-bar select as the project is: its trigger, its glyph, its chevron, its menu', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 120, { cpu: 4 }, 1000 / 120, 25)
    nextRead()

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
      `Mesures du moteur : 120${NBSP}FPS, 8,3${NBSP}ms, RAM${NBSP}391${NBSP}Mio`,
    )
  })

  it('writes each number and its units in the title bar’s one ink, the number alone a span', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 120, { cpu: 4 }, 1000 / 120, 25)
    nextRead()

    // The units are bare text: no tint of their own, nothing brighter than the bar.
    const parts = readings().map(reading =>
      [...reading.childNodes].map(part =>
        part instanceof Element ? [part.textContent, part.className] : part.textContent,
      ),
    )
    expect(parts).toEqual([
      [['120', BAR_INK], `${NBSP}FPS`],
      [['8,3', BAR_INK], `${NBSP}ms`],
      [`RAM${NBSP}`, ['391', BAR_INK], `${NBSP}Mio`],
    ])
    expect(readout()?.querySelector('.text-text')).toBeNull()
  })

  it('says in its tooltip the second’s worst image, the CPU’s time, the device’s and the wait', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 60, { cpu: 6.2, gpu: 9 }, 1000 / 60, 13)
    nextRead()
    // 16,7 ms on screen, of which the device's 9 ms: 7,7 ms left.
    expect(tipOf(trigger())).toContain(
      `pire image 16,7${NBSP}ms ; processeur, rendu du moteur 6,2${NBSP}ms ; carte graphique 9,0${NBSP}ms ; le reste, attente de l’écran, pas du jeu et travail de la page 7,7${NBSP}ms.`,
    )

    draw.rest()
    draw(1000 / 60, { cpu: 6.2 }, 1000 / 60, 60)
    nextRead()
    expect(tipOf(trigger())).toContain('carte graphique sans mesure')
  })

  it('keeps each cell as wide as its usual reading, its spare room before it', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 120, { cpu: 4 }, 1000 / 120, 25)
    nextRead()
    const widths = () => cells().map(cell => [usual(cell)?.textContent, usual(cell)?.className])
    const three = widths()
    draw(1000 / 90, { cpu: 4 }, 1000 / 120, 90)
    nextRead()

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

  it('writes a time past 99,9 ms whole in its cell, which widens for it, and a rate to a tenth', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(250, { cpu: 30, gpu: 180.4 }, 1000 / 60, 4)
    nextRead()

    expect(texts()).toEqual([`4,0${NBSP}FPS`, `250,0${NBSP}ms`, `RAM${NBSP}391${NBSP}Mio`])
    expect(usual(cells()[1])?.textContent).toBe(`99,9${NBSP}ms`)
  })

  it('tints the rate and the ms together by the images’ pace, never the memory', () => {
    const draw = world()
    render(<EngineReadout />)
    const tones = () => readings().map(one => figure(one)?.className)
    // A second of images on a display refreshing every `refreshMs`, from a still frame.
    const second = (work: Work, intervalMs: number, refreshMs = 1000 / 60, cadenceTicks = 1) => {
      draw.rest()
      draw(intervalMs, work, refreshMs, Math.ceil(1000 / intervalMs), cadenceTicks)
      nextRead()
      return tones()
    }

    // 60 Hz: an image has 16,7 ms; four fifths of it are 13,3 ms.
    expect(second({ cpu: 13 }, 1000 / 60)).toEqual([BAR_INK, BAR_INK, BAR_INK])
    expect(second({ cpu: 4, gpu: 13.4 }, 1000 / 60)).toEqual([
      TONE_TEXT.warning,
      TONE_TEXT.warning,
      BAR_INK,
    ])
    expect(second({ cpu: 16.6 }, 1000 / 60)).toEqual([
      TONE_TEXT.warning,
      TONE_TEXT.warning,
      BAR_INK,
    ])
    // Images late, whatever their work: every second refresh missed.
    expect(second({ cpu: 4 }, 1000 / 30)).toEqual([TONE_TEXT.danger, TONE_TEXT.danger, BAR_INK])
    // The same images on a 30 Hz display keep to their time.
    expect(second({ cpu: 20 }, 1000 / 30, 1000 / 30)).toEqual([BAR_INK, BAR_INK, BAR_INK])
    // A 120 Hz display paced at 60: each image has two refreshes, 10 ms fits.
    expect(second({ cpu: 10 }, 1000 / 60, 1000 / 120, 2)).toEqual([BAR_INK, BAR_INK, BAR_INK])
  })

  it('reads the second’s mean, and its menu reads its worst image, and back', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 60, { cpu: 5 }, 1000 / 60, 31)
    draw(1000 / 30, { cpu: 11 }, 1000 / 60)
    nextRead()
    const rate = () => figure(readings()[0])?.textContent
    const ms = () => figure(readings()[1])?.textContent
    const hint = () => tipOf(trigger())
    /** The two rows of the readings, as the open menu ticks them. */
    const ticks = () => {
      act(() => trigger()?.click())
      const rows = screen
        .getAllByRole('menuitemradio')
        .map(one => [one.textContent, one.getAttribute('aria-checked')])
      shut()
      return rows
    }

    // 31 images in 533,3 ms: 30 of 16,7 ms and one of 33,3.
    expect(rate()).toBe('58')
    expect(ms()).toBe('17,2')
    expect(ticks()).toEqual([
      ['Moyenne sur 1 s', 'true'],
      ['Pire image sur 1 s', 'false'],
    ])
    expect(hint()).toMatch(/le temps que chaque image reste à l’écran/)
    // A click opens the menu; it switches nothing by itself.
    expect(trigger()?.hasAttribute('aria-pressed')).toBe(false)

    choose('Pire image sur 1 s')
    expect(rate()).toBe('30')
    expect(ms()).toBe('33,3')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(ticks()).toEqual([
      ['Moyenne sur 1 s', 'false'],
      ['Pire image sur 1 s', 'true'],
    ])

    choose('Moyenne sur 1 s')
    expect(rate()).toBe('58')
  })

  // Numbers that vanished read as a broken measure: the rest is said, and why.
  it('says « Au repos » at rest in place of the rate and the time, beside the memory', () => {
    world()
    render(<EngineReadout />)
    nextRead()

    expect(kinds()).toEqual(['cell', '│', 'cell'])
    expect(texts()).toEqual(['Au repos', `RAM${NBSP}391${NBSP}Mio`])
    expect(tipOf(trigger())).toMatch(/rien ne bouge dans la scène/)
    expect(tipOf(trigger())).not.toMatch(/Dernière mesure/)
  })

  it('says at rest the last mean read before it', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 60, { cpu: 5 }, 1000 / 60, 61)
    nextRead()
    act(() => void vi.advanceTimersByTime(1000))

    expect(texts()).toEqual(['Au repos', `RAM${NBSP}391${NBSP}Mio`])
    expect(tipOf(trigger())).toContain(
      `Dernière mesure avant le repos : 60${NBSP}FPS, 16,7${NBSP}ms.`.replaceAll(NBSP, ' '),
    )
  })

  it('keeps its menu at rest, the memory alone in sight', () => {
    world()
    render(<EngineReadout />)
    nextRead()
    act(() => trigger()?.click())

    expect(trigger()?.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getAllByRole('menuitemradio').map(one => one.textContent)).toEqual([
      'Moyenne sur 1 s',
      'Pire image sur 1 s',
    ])
    expect(screen.getByRole('menuitemcheckbox', { name: /Statistiques du moteur/ })).toBeTruthy()
    expect(texts()).toEqual(['Au repos', `RAM${NBSP}391${NBSP}Mio`])
    expect(trigger()).toHaveAccessibleName(`Mesures du moteur : Au repos, RAM${NBSP}391${NBSP}Mio`)
  })

  it('ticks its statistics row again while open, whoever switches them', () => {
    world()
    render(<EngineReadout />)
    nextRead()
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
    nextRead()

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
    nextRead()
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
    nextRead()
    act(() => trigger()?.click())
    expect(screen.getByRole('menu')).toBeTruthy()

    // No image in the last second, and no memory: the rest alone, the menu kept.
    act(() => void vi.advanceTimersByTime(1000))
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(texts()).toEqual(['Au repos'])
    expect(trigger()).toHaveAccessibleName('Mesures du moteur : Au repos')
    shut()
    expect(tipOf(trigger())).toMatch(/Au repos/)
  })

  it('says in its tooltip which reading it shows', () => {
    const draw = world()
    render(<EngineReadout />)
    draw(1000 / 60, { cpu: 5 }, 1000 / 60, 12)
    nextRead()
    expect(tipOf(trigger())).toContain('Les FPS et le temps moyens des images montrées')

    choose('Pire image sur 1 s')
    expect(tipOf(trigger())).toContain('l’à-coup que la moyenne cache')
    expect(tipOf(trigger())).not.toContain('Les FPS et le temps moyens des images montrées')
  })

  it('draws its three rows alike: no glyph on one alone', () => {
    world()
    render(<EngineReadout />)
    nextRead()
    act(() => trigger()?.click())
    // The two rows unticked, the worst image and the statistics, side by side.
    const mean = screen.getByRole('menuitemradio', { name: 'Pire image sur 1 s' })
    const stats = screen.getByRole('menuitemcheckbox', { name: /Statistiques du moteur/ })
    expect(stats.querySelectorAll('svg')).toHaveLength(mean.querySelectorAll('svg').length)
  })
})
