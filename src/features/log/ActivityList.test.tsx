// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineAction, registerActions } from '@/core/actions/registry'
import { act, render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { clearLog, useLogStore, type LogEntry } from '@/stores/editor'
import { ActivityList } from './ActivityList'
import { useLogFilters } from './logFilters'
import { OutputLogActions } from './OutputLog'

/** Ported from AI Desktop Studio's `ActivityList.test.tsx`, on the editor's log store. */

const entry = (overrides: Partial<LogEntry> = {}): LogEntry => ({
  id: 1,
  at: Date.UTC(2026, 7, 8, 10),
  level: 'error',
  topic: 'library',
  source: 'content',
  text: 'moss.png could not be imported',
  ...overrides,
})

// A failing command's line names its action: one registered here, titled by a key fr has.
registerActions([
  defineAction({
    name: 'logTest.fail',
    title: 'actions.editor.clearLog',
    description: 'A command that fails, for the Output Log to name.',
    input: z.object({}),
    risk: 'read',
    run: () => undefined,
  }),
])

beforeEach(() => {
  clearLog()
  useLogFilters.setState({ levels: [], topics: [], query: '' })
})

describe('a line of several rows', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('keeps its own height when a new line arrives above it', () => {
    // A row is measured when it is drawn, and not again when a line above it pushes it down.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      return new DOMRect(0, 0, 100, this.textContent?.includes('tall') ? 80 : 30)
    })
    const older = [entry({ id: 2, text: 'tall' }), entry({ id: 1, text: 'below' })]
    useLogStore.setState({ entries: older })
    render(<ActivityList whole />)

    act(() => useLogStore.setState({ entries: [entry({ id: 3, text: 'new' }), ...older] }))

    const startOf = (text: string) =>
      screen.getByText(new RegExp(text)).closest<HTMLElement>('[data-index]')?.style.transform
    expect(startOf('new')).toBe('translateY(0px)')
    expect(startOf('tall')).toBe('translateY(30px)')
    expect(startOf('below')).toBe('translateY(110px)')
  })
})

describe('the journal, drawn', () => {
  // A selector deriving a fresh array is a new snapshot every render, which React answers with
  // another render — the panel threw "Maximum update depth exceeded" the moment it opened.
  it('renders its lines rather than looping on its own selector', () => {
    useLogStore.setState({ entries: [entry()] })

    render(<ActivityList />)

    expect(screen.getByText(/moss\.png/)).toBeInTheDocument()
  })

  // Hours and minutes, not one or the other: the shape of the kept formatter was asserted
  // nowhere, so dropping half of it left every test green.
  it('stamps each line with the time of day', () => {
    useLogStore.setState({ entries: [entry()] })

    render(<ActivityList />)

    expect(screen.getByText(/^\d{2}:\d{2}$/)).toBeInTheDocument()
  })

  it('says so when there is nothing to report', () => {
    render(<ActivityList />)

    expect(screen.getByText('Rien à signaler.')).toBeInTheDocument()
  })

  it('distinguishes an empty journal from one its filters emptied', () => {
    useLogStore.setState({ entries: [entry({ level: 'info' })] })
    useLogFilters.setState({ levels: ['error'] })

    render(<ActivityList />)

    expect(screen.getByText('Rien ne correspond à ce filtre.')).toBeInTheDocument()
  })

  it('shows the detail beside the message, which is what one is asked for', () => {
    useLogStore.setState({ entries: [entry({ detail: 'HTTP 429' })] })

    render(<ActivityList />)

    expect(screen.getByText('HTTP 429')).toBeInTheDocument()
  })

  // 🛑 The flyout cuts a detail to three lines; the panel does not. See `ActivityListMessage`.
  it('clamps a long detail in the flyout, and lets the panel show it whole', () => {
    const detail = 'x'.repeat(2_000)
    useLogStore.setState({ entries: [entry({ detail })] })

    const { unmount } = render(<ActivityList />)
    expect(screen.getByText(detail)).toHaveClass('line-clamp-3')
    unmount()

    render(<ActivityList whole />)
    expect(screen.getByText(detail)).not.toHaveClass('line-clamp-3')
  })

  // Not in the panel it opens: a button raising what one is already reading is a dead end.
  it('offers the Output Log from the flyout, and not from the Output Log', () => {
    const { unmount } = render(<ActivityList />)
    expect(screen.getByRole('button', { name: 'Ouvrir le Journal de sortie' })).toBeInTheDocument()
    unmount()

    render(<ActivityList whole />)
    expect(
      screen.queryByRole('button', { name: 'Ouvrir le Journal de sortie' }),
    ).not.toBeInTheDocument()
  })

  // `writeLog('warning', name, result.error)` is how every failing command writes: the error
  // alone would not say which command it answers.
  it('names the action a failing command ran, with its error under it', () => {
    useLogStore.setState({ entries: [entry({ source: 'logTest.fail', text: 'Expected number' })] })

    render(<ActivityList />)

    expect(screen.getByText('Vider le journal')).toBeInTheDocument()
    expect(screen.getByText('Expected number')).toHaveClass('font-mono')
  })
})

describe('the search of the Output Log', () => {
  // Typed in the panel's title row (`OutputLogActions`), read by the list under it.
  it('keeps the lines whose text or detail holds what is typed', async () => {
    useLogStore.setState({
      entries: [
        entry({ id: 1, text: 'moss.png could not be imported' }),
        entry({ id: 2, text: 'Script compiled', detail: 'main.ts:3:1 Unexpected token' }),
      ],
    })
    render(
      <>
        <OutputLogActions />
        <ActivityList whole />
      </>,
    )

    await userEvent.type(screen.getByRole('searchbox', { name: 'Rechercher…' }), 'unexpected')

    expect(screen.queryByText(/moss\.png/)).not.toBeInTheDocument()
    expect(screen.getByText('Script compiled')).toBeInTheDocument()
  })

  it('is the panel’s alone: the flyout keeps its row for the filters', () => {
    render(<ActivityList />)

    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  })

  // Kept in the store the flyout reads its filters from: a flyout narrowed by a word it does not
  // show would read as a journal that lost its lines.
  it('leaves the flyout unnarrowed by what the panel searches', () => {
    useLogStore.setState({ entries: [entry()] })
    useLogFilters.setState({ query: 'boat' })

    render(<ActivityList />)

    expect(screen.getByText(/moss\.png/)).toBeInTheDocument()
  })
})

describe('the filters of the journal', () => {
  // The French bundle joins the two with a no-break space, which eslint refuses as a literal —
  // named by code point here for the same reason `bundles.test.ts` names it.
  const menuFor = (family: string, choice: string) =>
    screen.getByRole('button', { name: `${family} : ${choice}` })

  /**
   * Eleven chips over two rows took a third of the panel. Collapsed, the button has to keep
   * saying what its family is filtering on — a menu that hid the choice would have traded a
   * crowded journal for a silent one, which is the failure this lot exists to avoid.
   */
  it('says on the closed button what each family is filtering on', () => {
    useLogFilters.setState({ levels: ['error'], topics: [] })

    render(<ActivityList />)

    expect(menuFor('Niveau', 'Échec')).toBeInTheDocument()
    expect(menuFor('Sujet', 'Tout')).toBeInTheDocument()
  })

  /**
   * `ToolButton` is square by gauge, so a label handed to it without `w-auto` is clipped to a
   * character or two — and an accessible name survives any amount of clipping.
   */
  it('gives the button back the width its label needs', () => {
    useLogFilters.setState({ levels: ['error'], topics: [] })

    render(<ActivityList />)

    expect(menuFor('Niveau', 'Échec')).toHaveClass('w-auto')
  })

  // jsdom lays nothing out, so the row is asserted where it is written — `min-w-0` with it,
  // since without it neither name truncates and the pair pushes past the panel.
  it('stands its two families on one row, each free to shrink', () => {
    render(<ActivityList />)

    const button = menuFor('Niveau', 'Tout')
    expect(button).toHaveClass('min-w-0', 'shrink')
    expect(button).not.toHaveClass('shrink-0')

    const row = button.closest('div.flex')
    expect(row).not.toHaveClass('flex-col')
    // The two menus and the button that raises the Output Log.
    expect(row?.querySelectorAll('button')).toHaveLength(3)
  })

  it('draws the choice, and does not merely name it', () => {
    useLogFilters.setState({ levels: ['error'], topics: [] })

    render(<ActivityList />)

    expect(menuFor('Niveau', 'Échec')).toHaveTextContent('Échec')
  })

  it('names every value it is narrowed to, not a count', () => {
    useLogFilters.setState({ levels: ['warn', 'error'] })

    render(<ActivityList />)

    expect(menuFor('Niveau', 'Avertissement ou Échec')).toBeInTheDocument()
  })

  it('ticks "Tout" for the family that narrows nothing, and only that one', async () => {
    useLogFilters.setState({ levels: ['error'], topics: [] })
    render(<ActivityList />)

    await userEvent.click(menuFor('Niveau', 'Échec'))
    expect(screen.getByRole('menuitemcheckbox', { name: 'Tout' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    expect(screen.getByRole('menuitemcheckbox', { name: 'Échec' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  it('clears one family from its menu and leaves the other filtering', async () => {
    useLogFilters.setState({ levels: ['error'], topics: ['import'] })
    render(<ActivityList />)

    await userEvent.click(menuFor('Niveau', 'Échec'))
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Tout' }))

    expect(useLogFilters.getState().levels).toEqual([])
    expect(useLogFilters.getState().topics).toEqual(['import'])
  })

  it('un-narrows a family by unticking what it was narrowed to', async () => {
    useLogFilters.setState({ levels: ['error'], topics: [] })
    render(<ActivityList />)

    await userEvent.click(menuFor('Niveau', 'Échec'))
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Échec' }))

    expect(useLogFilters.getState().levels).toEqual([])
  })

  // The subjects are the family with no glyph of their own: a missing `activity.topics.*` key
  // would have shown its raw key to nobody watching. `game` is the editor's own.
  it('offers every subject by name, glyphless', async () => {
    render(<ActivityList />)

    await userEvent.click(menuFor('Sujet', 'Tout'))

    expect(screen.getByRole('menuitemcheckbox', { name: 'Import' })).toBeInTheDocument()
    expect(screen.getByRole('menuitemcheckbox', { name: 'Jeu' })).toBeInTheDocument()
  })

  it('adds a value to what its family already narrows to', async () => {
    useLogFilters.setState({ levels: ['error'], topics: [] })
    render(<ActivityList />)

    await userEvent.click(menuFor('Niveau', 'Échec'))
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Avertissement' }))

    expect(useLogFilters.getState().levels).toEqual(['error', 'warn'])
  })

  it('keeps the level glyph at its size whatever the message is', () => {
    useLogStore.setState({ entries: [entry()] })

    const { container } = render(<ActivityList />)

    expect(container.querySelector('svg.shrink-0')).not.toBeNull()
  })
})
