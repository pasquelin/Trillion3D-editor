// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CategoryPanel, type CategoryLook } from './CategoryPanel'

type Thing = { key: string; name: string }

const thing = (name: string): Thing => ({ key: name.toLowerCase(), name })
const THINGS = ['One', 'Two', 'Three'].map(thing)
const SECTIONS = [{ id: 'all', title: 'Everything', items: THINGS }]
const keyOf = (item: Thing) => item.key

function panel(recents: () => readonly Thing[] = () => [], sections = SECTIONS) {
  const onActivate = vi.fn()
  const describe = vi.fn((item: Thing): CategoryLook => ({
    icon: '',
    ink: '',
    tile: '',
    title: item.name,
    subtitle: '',
  }))
  const { container } = render(
    <CategoryPanel
      panel="place"
      scId="test.panel"
      sections={sections}
      recents={{ title: 'Recent', read: recents }}
      keyOf={keyOf}
      describe={describe}
      categoryLabel="Category"
      categoryHint="Shows one family only"
      onActivate={onActivate}
      onDragStart={() => {}}
    />,
  )
  const root = container.firstElementChild
  if (!root) throw new Error('the panel drew nothing')
  return { onActivate, describe, root }
}

const search = () => screen.getByRole('searchbox')
/** The rows, not the category list's own options. */
const rowNames = () =>
  [...document.querySelectorAll('button[role="option"]')].map(one => one.textContent)
const row = (name: string) => {
  const found = [...document.querySelectorAll('button[role="option"]')].find(
    one => one.textContent === name,
  )
  if (!found) throw new Error(`no row ${name}`)
  return found
}
const sectionHead = () => screen.getByRole('button', { name: /Everything/ })
const lightOne = () => fireEvent.click(row('One'))

beforeEach(() => {
  // jsdom lays nothing out, and has no way to bring a row into sight.
  Element.prototype.scrollIntoView = vi.fn()
})

describe('Enter in a panel of things to add', () => {
  it('takes the lit row from the search field', () => {
    const { onActivate } = panel()
    lightOne()
    fireEvent.keyDown(search(), { key: 'Enter' })
    expect(onActivate).toHaveBeenCalledWith(THINGS[0])
  })

  it('takes the lit row from a row', () => {
    const { onActivate } = panel()
    lightOne()
    fireEvent.keyDown(row('One'), { key: 'Enter' })
    expect(onActivate).toHaveBeenCalledWith(THINGS[0])
  })

  it('takes nothing while an input method composes: it accepts the candidate', () => {
    const { onActivate } = panel()
    lightOne()
    fireEvent.keyDown(search(), { key: 'Enter', isComposing: true })
    expect(onActivate).not.toHaveBeenCalled()
  })

  it('leaves the arrows to an input method too, walking its candidates', () => {
    panel()
    lightOne()
    fireEvent.keyDown(search(), { key: 'ArrowDown', isComposing: true })
    expect(row('One').getAttribute('data-lit')).toBe('true')
  })

  it('takes nothing from a section’s head: Enter folds that section, and that alone', () => {
    const { onActivate } = panel()
    lightOne()
    fireEvent.keyDown(sectionHead(), { key: 'Enter' })
    expect(onActivate).not.toHaveBeenCalled()
  })

  it('takes nothing from the category list', () => {
    const { onActivate } = panel()
    lightOne()
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })
    expect(onActivate).not.toHaveBeenCalled()
  })

  it('still lets the arrows walk the rows from the search field', () => {
    const { onActivate } = panel()
    lightOne()
    fireEvent.keyDown(search(), { key: 'ArrowDown' })
    fireEvent.keyDown(search(), { key: 'Enter' })
    expect(onActivate).toHaveBeenCalledWith(THINGS[1])
  })
})

describe('what a panel of things to add pays for', () => {
  it('folds each row’s text once: a key typed folds the words, not every row again', () => {
    const items = Array.from({ length: 200 }, (_, at) => thing(`Thing ${at}`))
    panel(() => [], [{ id: 'all', title: 'Everything', items }])
    const normalize = vi.spyOn(String.prototype, 'normalize')
    fireEvent.change(search(), { target: { value: 'thing 19' } })
    const folds = normalize.mock.calls.length
    normalize.mockRestore()
    expect(folds).toBeLessThan(items.length)
    // And the search still finds: 19, 119 and 190 to 199.
    expect(rowNames()).toHaveLength(12)
  })

  it('still finds every word in any order, whatever accent or case it is typed in', () => {
    panel(() => [], [{ id: 'all', title: 'Forêt', items: [thing('Sapin vert'), thing('Rocher')] }])
    fireEvent.change(search(), { target: { value: 'VERT foret' } })
    expect(rowNames()).toEqual(['Sapin vert'])
  })

  it('describes no row again when the pointer enters and the recents are the same', () => {
    const { describe: described, root } = panel(() => [thing('One')])
    const before = described.mock.calls.length
    fireEvent.pointerEnter(root)
    expect(described.mock.calls.length).toBe(before)
  })

  it('takes recents that changed when the pointer enters', () => {
    let recent = [thing('One')]
    const { root } = panel(() => recent)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'recent' } })
    expect(rowNames()).toEqual(['One'])
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '' } })
    recent = [thing('Two'), thing('One')]
    fireEvent.pointerEnter(root)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'recent' } })
    expect(rowNames()).toEqual(['Two', 'One'])
  })
})

describe('a category chosen that leaves the list', () => {
  // A Level Sequence's stage come in front leaves out what only a scene holds, and the recents
  // with it: the panel lists every category again rather than « No match » under a list naming
  // nothing.
  it('falls back to every category', () => {
    const spare = [{ id: 'spare', title: 'Spare', items: [thing('Four')] }]
    const view = (sections: typeof SECTIONS) => (
      <CategoryPanel
        panel="place"
        scId="test.panel"
        sections={sections}
        keyOf={keyOf}
        describe={item => ({ icon: '', ink: '', tile: '', title: item.name, subtitle: '' })}
        categoryLabel="Category"
        categoryHint="Shows one family only"
        onActivate={() => {}}
      />
    )
    const { rerender } = render(view([...SECTIONS, ...spare]))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'spare' } })
    expect(rowNames()).toEqual(['Four'])

    rerender(view(SECTIONS))

    expect(rowNames()).toEqual(['One', 'Two', 'Three'])
    expect(screen.getByRole('combobox')).toHaveProperty('value', '')
  })
})
