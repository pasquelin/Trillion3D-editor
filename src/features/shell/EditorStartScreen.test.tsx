// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render, renderHook, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { onAction } from '@/core/actions/registry'
import { IS_MAC } from '@/helpers/platform'
import { englishReady, i18n, i18nReady } from '@/i18n/i18n'
import { useKnownRecords } from '@/project/projects'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { START_STEPS, useEditorStart, type StartWait } from './editorStart'
import { EditorStartScreen, WithStartScreen } from './EditorStartScreen'
import { keysQuiet } from './shortcuts'
import { useGlobalShortcuts } from './useGlobalShortcuts'

/** The projects this browser knows, as its database answers them. */
const known = vi.hoisted(() => ({ rows: new Array<ProjectRecord>() }))

vi.mock('@/vfs/database', () => ({
  STORES: { projects: 'projects', settings: 'settings' },
  dbAll: () => Promise.resolve([...known.rows]),
  dbGet: () => Promise.resolve(undefined),
  dbPut: () => Promise.resolve(),
  dbDelete: () => Promise.resolve(),
}))

const SUMMER: ProjectRecord = {
  id: 'summer',
  name: 'Summer',
  storage: 'opfs',
  created: Date.UTC(2026, 4, 1),
  opened: Date.UTC(2026, 7, 10),
}

/** The platform's command modifier: ⌘ on a Mac, Ctrl elsewhere. */
const CHORD: KeyboardEventInit = IS_MAC ? { metaKey: true } : { ctrlKey: true }

/** A text read as it is written: the French keeps its no-break space before a colon. */
const asWritten = { normalizer: (text: string) => text }

const wait = (on: StartWait['on'], step: StartWait['step'] = null, counts?: [number, number]) =>
  useEditorStart.setState({
    waiting: { on, step, completed: counts?.[0] ?? null, total: counts?.[1] ?? null },
  })

beforeAll(async () => {
  registerAllActions()
  await i18nReady
})

afterEach(() => {
  wait('engine')
  useEditorStart.setState({ wayOut: false, shownEarly: false })
  useProjectStore.setState({ known: false, project: null })
  known.rows = []
  useKnownRecords.setState({ records: null })
})

/** Every wait the start can show: each part, with no step yet and at each step it names. */
const EVERY_WAIT: [StartWait['on'], StartWait['step']][] = [
  ['project', null],
  ...(['engine', 'scene'] satisfies StartWait['on'][]).flatMap(on =>
    [null, ...START_STEPS].map((step): [StartWait['on'], StartWait['step']] => [
      on,
      // `as`: a name of `START_STEPS`, which holds the engine's steps alone.
      step as StartWait['step'],
    ]),
  ),
]

describe('the editor’s start screen', () => {
  it('says the editor loads, and under it the step under way: the project’s, the engine’s', () => {
    wait('project')
    render(<EditorStartScreen />)
    const title = screen.getByText(i18n.t('editorStart.title'))
    expect(screen.getByText(i18n.t('editorStart.project'))).toBeInTheDocument()
    act(() => wait('engine'))
    expect(screen.getByText(i18n.t('editorStart.engine'))).toBeInTheDocument()
    act(() => wait('scene'))
    expect(screen.getByText(i18n.t('editorStart.steps.opening'))).toBeInTheDocument()
    // The same title throughout: it is the editor that loads.
    expect(title).toBeInTheDocument()
  })

  it('with no project, says the editor loads and the engine’s step alone', () => {
    wait('engine', 'lightingPrograms', [2, 8])
    render(<EditorStartScreen />)
    expect(screen.getByText(i18n.t('editorStart.title'))).toBeInTheDocument()
    expect(
      screen.getByText(i18n.t('editorStart.steps.lightingPrograms'), asWritten),
    ).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25')
  })

  it('with a project and a scene, shows the scene’s step under the editor’s title', () => {
    wait('scene', 'fields', [1, 4])
    render(<EditorStartScreen />)
    const status = screen.getByRole('status')
    const title = screen.getByText(i18n.t('editorStart.title'))
    const step = screen.getByText(i18n.t('editorStart.steps.fields'))
    expect(status.contains(title) && status.contains(step)).toBe(true)
    expect(title.compareDocumentPosition(step)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  // Its loading words: the tips and what the editor is, beside them, name it as they may.
  it.each(['fr', 'en'])('never names the scene, in any state (%s)', async language => {
    await englishReady()
    const before = i18n.language
    await i18n.changeLanguage(language)
    try {
      wait('project')
      render(<EditorStartScreen />)
      for (const [on, step] of EVERY_WAIT) {
        act(() => wait(on, step))
        expect(screen.getByRole('status').textContent).not.toMatch(/scène|scene/i)
      }
    } finally {
      await i18n.changeLanguage(before)
    }
  })

  it('follows the engine’s step in the editor’s words, its count as a bar', () => {
    wait('scene', 'lightingPrograms', [3, 4])
    render(<EditorStartScreen />)
    expect(
      screen.getByText(i18n.t('editorStart.steps.lightingPrograms'), asWritten),
    ).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '75')
    act(() => wait('scene', 'image'))
    expect(screen.getByText(i18n.t('editorStart.steps.image'), asWritten)).toBeInTheDocument()
    // A step that counts nothing draws no bar.
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('holds its place as its count and its way out come and go: nothing on it moves', () => {
    wait('scene', 'image')
    render(<EditorStartScreen />)
    const column = screen.getByRole('status').parentElement
    // Each box's classes, `invisible` aside: what places it, not whether it is drawn.
    const boxes = () =>
      [...(column?.children ?? [])].map(box =>
        [...box.classList].filter(name => name !== 'invisible'),
      )
    // No count yet: the bar's room is held, unseen and unread.
    const held = boxes()
    expect(column?.querySelector('[aria-hidden="true"].invisible')).not.toBeNull()
    act(() => wait('scene', 'lightingPrograms', [1, 4]))
    // The bar in the same box as its room: the same boxes, the room drawn.
    expect(boxes()).toEqual(held)
    expect(column?.querySelector('.invisible')).toBeNull()
    // The way out hangs under the wait, out of its flow.
    act(() => useEditorStart.setState({ wayOut: true }))
    expect(
      screen.getByRole('button', { name: i18n.t('editorStart.showEditor') }).parentElement,
    ).toHaveClass('absolute')
  })

  it('fades out once the editor has started, out of reach as it fades, and stays gone', async () => {
    wait('project')
    const { container } = render(<EditorStartScreen />)
    expect(container.firstElementChild).toHaveAttribute('data-start-cover')
    act(() => useEditorStart.setState({ waiting: null }))
    // Fading over the editor: its last words kept, out of reach of the pointer, the focus, a reader.
    const fading = container.firstElementChild
    expect(fading).toHaveAttribute('inert')
    expect(fading).toHaveClass('opacity-0')
    expect(fading?.textContent).toContain(i18n.t('editorStart.title'))
    // The panels are back under it: the frame lays out at its own least size, not a phone's.
    expect(fading).not.toHaveAttribute('data-start-cover')
    await waitFor(() => expect(container.childElementCount).toBe(0))
  })

  it('says its sentence and its step alone to a reader of the page, as they change', () => {
    wait('scene', 'fields', [1, 4])
    render(<EditorStartScreen />)
    const status = screen.getByRole('status')
    const words = i18n.t('editorStart.title') + i18n.t('editorStart.steps.fields')
    // Never held back: a busy region says nothing until it is no longer busy.
    expect(status).not.toHaveAttribute('aria-busy')
    expect(status).toHaveAttribute('aria-live', 'polite')
    // The sentence and its step alone: the bar's every tick is not read out, nor the way out.
    expect(status.textContent).toBe(words)
    expect(status.contains(screen.getByRole('progressbar'))).toBe(false)
    act(() => useEditorStart.setState({ wayOut: true }))
    const wayOut = screen.getByRole('button', { name: i18n.t('editorStart.showEditor') })
    expect(status.contains(wayOut)).toBe(false)
  })
})

describe('the way out of the start screen', () => {
  const showLabel = () => i18n.t('editorStart.showEditor')

  it('is not offered before the screen has stood a while', () => {
    wait('scene', 'models', [1, 9])
    render(<EditorStartScreen />)
    expect(screen.queryByRole('button', { name: showLabel() })).toBeNull()
  })

  it('explains itself in a tooltip drawn over the screen, out of anything held inert', async () => {
    wait('scene', 'models', [1, 9])
    render(
      <WithStartScreen>
        <EditorStartScreen />
      </WithStartScreen>,
    )
    act(() => useEditorStart.setState({ wayOut: true }))
    await userEvent.hover(screen.getByRole('button', { name: showLabel() }))
    const tip = await waitFor(() => screen.getByRole('tooltip'), { timeout: 3000 })
    // As written: the French keeps its no-break space before a colon.
    expect(tip.textContent).toBe(i18n.t('editorStart.showEditorHint'))
    expect(tip.closest('[inert]')).toBeNull()
    // After the screen in the page's order, on its layer: drawn over it.
    expect(screen.getByRole('status').compareDocumentPosition(tip)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
  })

  it('once offered, shows the editor for good, from the keyboard', async () => {
    // Offered once the last project's reopening is known (`followEditorStart`). `as`: only
    // whether a project is open is read here, not what it holds.
    useProjectStore.setState({ known: true, project: { name: 'Summer' } as never })
    wait('scene', 'models', [1, 9])
    const { container } = render(<EditorStartScreen />)
    act(() => useEditorStart.setState({ wayOut: true }))
    const button = screen.getByRole('button', { name: showLabel() })
    button.focus()
    await userEvent.keyboard('{Enter}')
    expect(useEditorStart.getState().waiting).toBeNull()
    await waitFor(() => expect(container.childElementCount).toBe(0))
  })
})

describe('the editor while the start screen stands', () => {
  it('hears no shortcut while the screen stands', () => {
    wait('project')
    expect(keysQuiet(new KeyboardEvent('keydown', { key: 's', metaKey: true }))).toBe(true)
    useEditorStart.setState({ waiting: null })
    expect(keysQuiet(new KeyboardEvent('keydown', { key: 's', metaKey: true }))).toBe(false)
  })

  it('keeps a chord the editor binds from the browser while the screen stands, and runs it not', () => {
    wait('project')
    const ran: string[] = []
    const stop = onAction(event => void ran.push(event.name))
    const { unmount } = renderHook(() => useGlobalShortcuts())
    const press = (init: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    // Save: the editor's, no "Save Page As" over its start screen.
    expect(press({ key: 's', code: 'KeyS', ...CHORD })).toBe(true)
    // The developer tools: none of the editor's.
    expect(press({ key: 'i', code: 'KeyI', altKey: true, ...CHORD })).toBe(false)
    expect(ran).toEqual([])
    unmount()
    stop()
  })
})

describe('the start page once the editor has loaded with no project', () => {
  /** Loaded, the last project's reopening having found none. */
  const loadedWithNone = () =>
    act(() => {
      useProjectStore.setState({ known: true, project: null })
      useEditorStart.setState({ waiting: null })
    })

  it('gives the loading’s place to the two ways to a project, the one fading into the other', () => {
    wait('engine')
    render(<EditorStartScreen />)
    const place = screen.getByRole('status').closest('[data-start-loading]')
    loadedWithNone()
    // The same place, holding both: the loading faded out and out of reach, the ways in.
    expect(screen.getByRole('status').closest('[data-start-loading]')).toBe(place)
    const [loading, ways] = [...(place?.children ?? [])]
    expect(loading).toHaveClass('opacity-0')
    expect(loading).toHaveAttribute('inert')
    expect(ways).not.toHaveClass('opacity-0')
    expect(ways?.querySelectorAll('button')).toHaveLength(2)
    expect(screen.getByRole('button', { name: i18n.t('project.open') })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: i18n.t('project.create') })).toBeInTheDocument()
  })

  // The reopening stuck, the person showed the editor: never an empty centre.
  it('shown before the last project’s reopening is known, says it and offers the two ways', () => {
    wait('project')
    render(<EditorStartScreen />)
    act(() => useEditorStart.setState({ waiting: null, shownEarly: true }))
    expect(screen.getByText(i18n.t('editorStart.reopening'), asWritten)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: i18n.t('project.open') })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: i18n.t('project.create') })).toBeInTheDocument()
  })

  it('keeps the tips while it loads, then gives their place to the projects this browser knows', async () => {
    known.rows = [SUMMER]
    useKnownRecords.setState({ records: [SUMMER] })
    wait('engine')
    render(<EditorStartScreen />)
    const tips = document.querySelector('[data-tips]')?.parentElement
    expect(tips).not.toHaveClass('opacity-0')
    expect(screen.queryByText('Summer')).toBeNull()
    loadedWithNone()
    const row = await screen.findByText('Summer')
    // In the tips' place, over them: the card fades out there, out of reach.
    expect(tips).toHaveClass('opacity-0')
    expect(tips).toHaveAttribute('inert')
    expect(tips?.parentElement?.contains(row)).toBe(true)
  })

  it('keeps the tips when this browser knows no project', async () => {
    wait('engine')
    render(<EditorStartScreen />)
    loadedWithNone()
    await screen.findByRole('button', { name: i18n.t('project.create') })
    expect(document.querySelector('[data-tips]')?.parentElement).not.toHaveClass('opacity-0')
  })

  it('fades out over the editor once a project opens', () => {
    wait('engine')
    const { container } = render(<EditorStartScreen />)
    loadedWithNone()
    // `as`: only whether a project is open is read here, not what it holds.
    act(() => useProjectStore.setState({ project: { name: 'Summer' } as never }))
    expect(container.firstElementChild).toHaveClass('opacity-0')
    expect(container.firstElementChild).toHaveAttribute('inert')
  })
})
