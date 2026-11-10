// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { mdiBrush, mdiCursorDefaultOutline, mdiEraser, mdiPencil } from '@mdi/js'
import { act, render, screen } from '@/testing/library-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { showSection, useToolSections } from '@/stores/toolSections'
import { Toolbar } from './Toolbar'
import { useSectionTools, type SectionedTool, type ToolSections } from './toolSections'

/** A made-up mode with two sections, as a model editor's Sculpt and Skeleton would declare them. */
const FAKE: ToolSections = {
  remember: 'fake',
  list: [
    { id: 'first', labelKey: 'common.save', descriptionKey: 'common.close', icon: mdiBrush },
    { id: 'second', labelKey: 'common.close', descriptionKey: 'common.save', icon: mdiEraser },
  ],
}

// Named by existing keys: the labels below are French because they come from the i18n bundle.
const TOOLS: SectionedTool[] = [
  { id: 'select', labelKey: 'common.close', icon: mdiCursorDefaultOutline },
  { id: 'brush', labelKey: 'common.save', icon: mdiBrush, section: 'first' },
  { id: 'smudge', labelKey: 'common.cancel', icon: mdiPencil, section: 'first' },
  { id: 'eraser', labelKey: 'common.delete', icon: mdiEraser, section: 'second' },
]

function Column({ sections = FAKE, active }: { sections?: ToolSections; active: string }) {
  const tools = useSectionTools(sections, TOOLS, active)
  return <Toolbar tools={tools} activeTool={active} />
}

const shownIds = () =>
  screen.getAllByRole('button').map(button => button.getAttribute('aria-label') ?? '')

beforeEach(() => useToolSections.setState({ shown: {} }))

describe('a tool column in sections', () => {
  it('shows the tools without a section and those of the first section', () => {
    render(<Column active="select" />)

    expect(shownIds()).toEqual(['Fermer', 'Enregistrer', 'Annuler'])
  })

  it('shows the section chosen, and only it', () => {
    render(<Column active="select" />)

    act(() => showSection('fake', 'second'))

    expect(shownIds()).toEqual(['Fermer', 'Supprimer'])
  })

  it('brings forward the section of a tool armed elsewhere — a key, an agent', () => {
    const { rerender } = render(<Column active="select" />)

    rerender(<Column active="eraser" />)

    expect(shownIds()).toEqual(['Fermer', 'Supprimer'])
    expect(useToolSections.getState().shown.fake).toBe('second')
  })

  it('keeps a section picked by hand while the same tool stays armed', () => {
    const { rerender } = render(<Column active="brush" />)

    act(() => showSection('fake', 'second'))
    rerender(<Column active="brush" />)

    expect(shownIds()).toEqual(['Fermer', 'Supprimer'])
  })

  // The mode menu enters a mode on a section: the tool still in hand from before must not undo it.
  it('keeps the section asked for when the mode comes up with a tool of another', () => {
    const { rerender } = render(<Column active="select" />)
    const other: ToolSections = { ...FAKE, remember: 'other' }
    rerender(<Column sections={other} active="select" />)

    act(() => showSection('fake', 'second'))
    rerender(<Column active="brush" />)

    expect(shownIds()).toEqual(['Fermer', 'Supprimer'])
  })

  it('remembers the section per mode across a remount', () => {
    const { unmount } = render(<Column active="select" />)
    act(() => showSection('fake', 'second'))
    unmount()

    render(<Column active="select" />)

    expect(shownIds()).toEqual(['Fermer', 'Supprimer'])
    expect(useToolSections.getState().shown).toEqual({ fake: 'second' })
  })

  it('falls back to the first section when the one remembered is no longer declared', () => {
    useToolSections.setState({ shown: { fake: 'gone' } })

    render(<Column active="select" />)

    expect(shownIds()).toEqual(['Fermer', 'Enregistrer', 'Annuler'])
  })
})

describe('the sections kept in the browser', () => {
  it('reads them back after a reload, and drops what is not a section by mode', async () => {
    localStorage.setItem(
      't3d-editor:tool-sections',
      JSON.stringify({ state: { shown: { landscape: 'paint' } }, version: 0 }),
    )
    await useToolSections.persist.rehydrate()
    expect(useToolSections.getState().shown).toEqual({ landscape: 'paint' })

    localStorage.setItem(
      't3d-editor:tool-sections',
      JSON.stringify({ state: { shown: { landscape: 3 } }, version: 0 }),
    )
    await useToolSections.persist.rehydrate()
    expect(useToolSections.getState().shown).toEqual({})
  })
})
