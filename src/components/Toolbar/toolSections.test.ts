// @vitest-environment jsdom
import { mdiBrush, mdiCursorDefaultOutline, mdiEraser, mdiPencil } from '@mdi/js'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  sectionShown,
  showSection,
  showToolSection,
  toolOfSection,
  useToolSections,
} from '@/stores/toolSections'
import { sectionTools, type SectionedTool } from './toolSections'

// A made-up column, as a model editor's Sculpt and Skeleton sections would fill one.
const TOOLS: SectionedTool[] = [
  { id: 'select', labelKey: 'common.close', icon: mdiCursorDefaultOutline },
  { id: 'brush', labelKey: 'common.save', icon: mdiBrush, section: 'first' },
  { id: 'smudge', labelKey: 'common.cancel', icon: mdiPencil, section: 'first' },
  { id: 'eraser', labelKey: 'common.delete', icon: mdiEraser, section: 'second' },
  { id: 'view', labelKey: 'common.close', icon: mdiBrush, separatorBefore: true },
]

const drawn = (shown: string | undefined) =>
  sectionTools(TOOLS, shown).map(tool => `${tool.separatorBefore ? '| ' : ''}${tool.id}`)

const landscapeShown = () => sectionShown('landscape')(useToolSections.getState())

beforeEach(() => useToolSections.setState({ shown: {} }))

describe('a tool column in sections', () => {
  it('draws the tools of no section and the shown section’s, one rule before that section', () => {
    expect(drawn('first')).toEqual(['select', '| brush', 'smudge', '| view'])
    expect(drawn('second')).toEqual(['select', '| eraser', '| view'])
  })

  it('keeps every tool, and their own rules, for a mode without sections', () => {
    expect(sectionTools(TOOLS, undefined)).toBe(TOOLS)
  })
})

describe('the section a mode shows', () => {
  it('is the first one until another is chosen, and none for a mode without sections', () => {
    expect(landscapeShown()).toBe('manage')
    expect(sectionShown('foliage')(useToolSections.getState())).toBeUndefined()

    showSection('landscape', 'paint')

    expect(landscapeShown()).toBe('paint')
  })

  it('falls back to the first section when the one remembered is no longer declared', () => {
    useToolSections.setState({ shown: { landscape: 'gone' } })

    expect(landscapeShown()).toBe('manage')
  })

  it('follows a tool armed, by the section it is in', () => {
    showToolSection('landscape', 'scatter')
    expect(landscapeShown()).toBe('paint')

    // A tool of no section (Select) leaves it alone.
    showToolSection('landscape', 'select')
    expect(landscapeShown()).toBe('paint')
  })
})

describe('the tool a section shown puts in hand', () => {
  const none = () => false

  it('is its first tool, when the tool held is one of another section', () => {
    expect(toolOfSection('landscape', 'paint', 'raise', none)).toBe('paint')
  })

  it('is none when the tool held is one of the section, or of none', () => {
    expect(toolOfSection('landscape', 'sculpt', 'raise', none)).toBeUndefined()
    expect(toolOfSection('landscape', 'paint', 'select', none)).toBeUndefined()
  })

  // Raise in hand, its terrain's edit layer gone: the column greys it, Ramp writes none.
  it('is the section’s first tool the column lets work when it greys the one held', () => {
    const editing = new Set(['raise', 'erase', 'smooth', 'flatten'])
    expect(toolOfSection('landscape', 'sculpt', 'raise', id => editing.has(id))).toBe('ramp')
    expect(toolOfSection('landscape', 'sculpt', 'raise', () => true)).toBe('select')
  })

  // Raise in hand, a terrain with no edit layer: Paint mask is greyed, Paint ground is not.
  it('skips a tool the column greys', () => {
    expect(toolOfSection('landscape', 'paint', 'raise', id => id === 'paint')).toBe('paintGround')
  })

  // No terrain at all: every Paint tool is greyed, and nothing the column greys stays in hand.
  it('is Select, which puts the tool down, when the column greys every tool of the section', () => {
    expect(toolOfSection('landscape', 'paint', 'raise', () => true)).toBe('select')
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
