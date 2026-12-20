// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { createPanelsStore, PanelsProvider } from '@pasquelin/panels'
import type { ComponentProps } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import * as styles from '@/components/styles'
import { registerAllActions } from '@/core/actions/catalog'
import type { Command } from '@/core/history'
import type { FrameReadout } from '@/engine/frameReadout'
import type { Level } from '@/model/level'
import { SCENE_DOCUMENT, useLevelStore } from '@/stores/level'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { act, render, scElement } from '@/testing/library-fixtures'
import { parsedProject } from '@/testing/project-fixtures'
import { Header } from './Header'
import HEADER_SOURCE from './Header.tsx?raw'

const MEBIBYTE = 1024 * 1024

/** What the readout reads, set by each test: a drawn frame, or the memory alone at rest. */
const reading = vi.hoisted(() => ({ current: null as FrameReadout | null }))
vi.mock('@/engine/frameReadout', async original => ({
  ...(await original<typeof import('@/engine/frameReadout')>()),
  useFrameReadout: () => reading.current,
}))

/**
 * The shared parts a control of the title bar's right group may come from, each marking what it
 * drew: a control found outside every mark was written by hand, whatever classes it copied.
 */
vi.mock('@/components/TitleBarSelect', async original => {
  const real = await original<typeof import('@/components/TitleBarSelect')>()
  return {
    TitleBarSelect: (props: ComponentProps<typeof real.TitleBarSelect>) => (
      <div data-shared="TitleBarSelect" className="contents">
        <real.TitleBarSelect {...props} />
      </div>
    ),
  }
})
vi.mock('@/components/ToolButton', async original => {
  const real = await original<typeof import('@/components/ToolButton')>()
  return {
    ...real,
    ToolButton: (props: ComponentProps<typeof real.ToolButton>) => (
      <div data-shared="ToolButton" className="contents">
        <real.ToolButton {...props} />
      </div>
    ),
  }
})

const PROJECT = parsedProject()

/** The title bar's own looks, by name: every `TITLE_BAR_*` that `styles` exports. */
const TITLE_BAR = Object.entries(styles).flatMap(([name, value]) =>
  name.startsWith('TITLE_BAR_') && typeof value === 'string' ? [{ name, value }] : [],
)

const wears = (element: Element, token: string) =>
  token
    .split(' ')
    .filter(Boolean)
    .every(one => element.classList.contains(one))

const CONTROL = 'button, a, input, select, textarea, [role], [tabindex]'

/**
 * Whatever a person can press or reach by Tab in the header's right group, outermost only: a
 * glyph's own role inside a button is that button's.
 */
function rightGroupControls() {
  const group = document.querySelector('header')?.children[1]
  if (!group) throw new Error('No right group in the header')
  return [...group.querySelectorAll(CONTROL)].filter(
    one => !one.closest('[role="menu"]') && !one.parentElement?.closest(CONTROL),
  )
}

/** The header, its project list's first reading settled. */
async function renderHeader() {
  await act(async () => {
    render(
      <PanelsProvider store={createPanelsStore()} storage={null}>
        <Header />
      </PanelsProvider>,
    )
  })
}

beforeAll(() => registerAllActions())

const RECORD: ProjectRecord = {
  id: PROJECT.id,
  name: 'Claude leak check',
  storage: 'memory',
  created: 0,
  opened: 0,
}

/**
 * The right group as written in `Header.tsx`: from its own `ms-auto` box to the end of the header.
 * Every class string in it that sets an ink or a size of words — a literal `text-*` — is written by
 * hand; a token carries those instead.
 */
function handWrittenWords(): string[] {
  const from = HEADER_SOURCE.indexOf('<div className="ms-auto')
  const to = HEADER_SOURCE.indexOf('</header>', from)
  if (from < 0 || to < 0) throw new Error('No right group in Header.tsx')
  const group = HEADER_SOURCE.slice(from, to)
  const classes = [...group.matchAll(/className=(?:"([^"]*)"|\{((?:[^{}]|\{[^{}]*\})*)\})/g)]
  return classes.flatMap(([whole, literal, expression]) => {
    const strings =
      literal !== undefined
        ? [literal]
        : [...(expression ?? '').matchAll(/(['"`])((?:(?!\1).)*)\1/g)].map(one => one[2] ?? '')
    return strings.some(one => /(^|[\s:])text-[a-z]/.test(one)) ? [whole] : []
  })
}

afterEach(() => {
  reading.current = null
  useProjectStore.setState({ project: null, record: null, known: false })
  useLevelStore.setState({ level: null, path: null, savedMark: null })
})

describe('the header’s right group', () => {
  it.each([
    [
      'drawn',
      {
        fps: 120,
        ms: 8.3,
        worstMs: 9.1,
        cpuMs: 4,
        gpuMs: 7,
        waitMs: 1.3,
        pace: 'fits' as const,
        heapBytes: 391 * MEBIBYTE,
        last: null,
      },
    ],
    [
      'at rest',
      {
        fps: null,
        ms: null,
        worstMs: null,
        cpuMs: null,
        gpuMs: null,
        waitMs: null,
        pace: null,
        heapBytes: 391 * MEBIBYTE,
        last: null,
      },
    ],
  ])(
    'draws every control from a shared title-bar part, the readout %s included',
    async (_, frame) => {
      reading.current = frame
      useProjectStore.setState({ project: PROJECT, record: RECORD, known: true })
      await renderHeader()

      const controls = rightGroupControls()
      const readout = scElement('header.readout')?.closest('button')
      // The readout, the project and the settings at least: an empty list would prove nothing.
      expect(readout && controls.includes(readout)).toBe(true)
      expect(controls.length).toBeGreaterThanOrEqual(3)

      const looks = controls.map(control => {
        const words = /\S/.test(control.textContent ?? '')
        return {
          control: control.getAttribute('aria-label') ?? control.textContent,
          part: control.closest('[data-shared]')?.getAttribute('data-shared') ?? null,
          // A control that writes words writes them at the bar's size, in one of its looks.
          tiny: words ? control.classList.contains('text-tiny') : 'no words',
          token: words
            ? (TITLE_BAR.find(one => wears(control, one.value))?.name ?? null)
            : 'no words',
          status: wears(control, styles.STATUS_BUTTON),
        }
      })
      for (const look of looks)
        expect(look).toEqual({
          control: look.control,
          part: expect.stringMatching(/^(TitleBarSelect|ToolButton)$/),
          tiny: look.tiny === 'no words' ? 'no words' : true,
          token: look.token === 'no words' ? 'no words' : expect.stringMatching(/^TITLE_BAR_/),
          status: false,
        })
      // Both selects of the group are the one shared part.
      expect(looks.filter(one => one.part === 'TitleBarSelect')).toHaveLength(2)
    },
  )

  it('writes its words outside the controls in the title bar’s own looks, never by hand', async () => {
    reading.current = {
      fps: null,
      ms: null,
      worstMs: null,
      cpuMs: null,
      gpuMs: null,
      waitMs: null,
      pace: null,
      heapBytes: null,
      last: null,
    }
    useProjectStore.setState({ project: PROJECT, record: RECORD, known: true })
    useLevelStore.setState({
      document: SCENE_DOCUMENT,
      path: 'Scenes/Main.scene.json',
      // `as`: the header reads the level's name alone.
      level: { name: 'Main' } as unknown as Level,
      // `as`: any mark other than the history's makes the scene unsaved, its dot in sight.
      savedMark: {} as Command<Level>,
    })
    await renderHeader()

    const group = document.querySelector('header')?.children[1]
    if (!group) throw new Error('No right group in the header')
    // Each element holding words of its own, outside every control and shared part.
    const words = [group, ...group.querySelectorAll('*')].filter(
      one =>
        !one.closest(CONTROL) &&
        !one.closest('[data-shared]') &&
        [...one.childNodes].some(node => node.nodeType === 3 && /\S/.test(node.textContent ?? '')),
    )
    expect(words.map(one => one.textContent)).toEqual(['Main', '●'])
    /** The look an element takes its words from: its own, or the nearest box's in the group. */
    const lookOf = (one: Element) => {
      for (let at: Element | null = one; at && at !== group; at = at.parentElement) {
        const token = TITLE_BAR.find(each => wears(at, each.value))
        if (token) return token.name
      }
      return null
    }
    expect(words.map(one => [one.textContent, lookOf(one)])).toEqual([
      ['Main', 'TITLE_BAR_LABEL'],
      ['●', 'TITLE_BAR_LABEL'],
    ])
    expect(handWrittenWords()).toEqual([])
  })
})
