// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TREE_PINNED } from '@/components/TreeViewRow'
import { createActor, emptyLevel, lightActor, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { openLevel } from '@/stores/level'
import { Outliner } from './Outliner'
import { shownOutlinerColumns } from './outlinerColumns'
import { DEFAULT_OUTLINER_VIEW, useOutlinerView } from './outlinerView'

/** The Outliner's optional columns, drawn as the Content Browser's list draws its own. */

const lamp: Actor = { ...lightActor('spot', 'Lamp'), id: 'lamp' }
const props: Actor = { ...createActor('group', { name: 'Props' }), id: 'props' }
const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate', parentId: 'props' }
const barrel: Actor = { ...meshActor('cylinder', 'Barrel'), id: 'barrel' }
const NAMES = ['Scène', 'Lamp', 'Props', 'Crate', 'Barrel']

const head = () => screen.queryByText('Nom')?.closest('.border-b') ?? null
const titles = () =>
  [...(head()?.querySelectorAll('span.truncate') ?? [])].map(one => one.textContent)
const row = (name: string) => screen.getByText(name).closest('[role="treeitem"]')
/** One row's value in one column, read where the row draws it. */
const cell = (name: string, column: string) =>
  row(name)?.querySelector<HTMLElement>(`[data-column="${column}"]`) ?? null
/** The rows top to bottom, by the name each starts with. */
const order = () =>
  screen.getAllByRole('treeitem').map(one => NAMES.find(name => one.textContent?.startsWith(name)))
const sortField = () => {
  const field = document.querySelector('[data-sc="field:outliner.sort"]')
  if (!(field instanceof HTMLSelectElement)) throw new Error('no sort field')
  return field
}
const turnOn = (columns: { type: boolean; id: boolean }) =>
  act(() => useOutlinerView.setState({ columns }))

/** The width every element measures under jsdom, here narrowed for one test. */
const width = (pixels: number) =>
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    value: pixels,
  })

beforeEach(() => {
  useOutlinerView.setState(DEFAULT_OUTLINER_VIEW)
  openLevel('Scenes/Main.scene.json', {
    ...emptyLevel('Main'),
    actors: [lamp, props, crate, barrel],
  })
})

afterEach(() => width(640))

describe('the Outliner’s columns', () => {
  it('draws no head while no column is on', () => {
    render(<Outliner />)

    expect(head()).toBeNull()
    expect(cell('Crate', 'type')).toBeNull()
  })

  it('names the columns turned on in a head, each title explaining itself', () => {
    turnOn({ type: true, id: true })
    render(<Outliner />)

    expect(titles()).toEqual(['Nom', 'Sorte', 'Identifiant'])
    for (const title of ['Nom', 'Sorte', 'Identifiant']) {
      const tip = screen.getByText(title).closest('[data-tooltip-content]')
      expect(tip?.getAttribute('data-tooltip-content')).toMatch(/.{40,}/)
    }
  })

  it('puts each actor’s kind and identifier under their titles, at any depth', () => {
    turnOn({ type: true, id: true })
    render(<Outliner />)

    expect(cell('Lamp', 'type')?.textContent).toBe('Lumière')
    expect(cell('Lamp', 'id')?.textContent).toBe('lamp')
    // Inside a group, one step further in: its cells keep the same widths, in the same order.
    expect(row('Crate')?.getAttribute('aria-level')).toBe('3')
    expect(cell('Crate', 'type')?.textContent).toBe('Forme')
    for (const column of ['type', 'id']) {
      const title = screen.getByText(column === 'type' ? 'Sorte' : 'Identifiant').parentElement
      expect(cell('Crate', column)?.style.width).toBe(title?.style.width)
      expect(cell('Lamp', column)?.style.width).toBe(title?.style.width)
    }
    // The eye's slot at the rows' end, kept empty at the head's.
    expect(head()?.firstElementChild?.lastElementChild?.className).toBe(TREE_PINNED)
  })

  it('orders by name from the name’s title, then back to the scene’s order', () => {
    turnOn({ type: true, id: false })
    render(<Outliner />)
    const name = () => screen.getByRole('button', { name: 'Nom' })
    expect(order()).toEqual(['Scène', 'Lamp', 'Props', 'Crate', 'Barrel'])

    fireEvent.click(name())
    expect(order()).toEqual(['Scène', 'Barrel', 'Lamp', 'Props', 'Crate'])
    expect(sortField().value).toBe('name')
    expect(name().className).toContain('font-medium')

    fireEvent.click(name())
    expect(order()).toEqual(['Scène', 'Props', 'Crate', 'Lamp', 'Barrel'])
    expect(sortField().value).toBe('nameDesc')

    fireEvent.click(name())
    expect(order()).toEqual(['Scène', 'Lamp', 'Props', 'Crate', 'Barrel'])
    expect(sortField().value).toBe('levelOrder')
    expect(name().className).not.toContain('font-medium')
  })

  it('takes a column turned off away from the head and the rows', () => {
    turnOn({ type: true, id: true })
    render(<Outliner />)
    turnOn({ type: true, id: false })

    expect(titles()).toEqual(['Nom', 'Sorte'])
    expect(cell('Lamp', 'id')).toBeNull()
  })
})

describe('a narrow Outliner', () => {
  it('gives the identifier up first, then the kind, keeping the head', () => {
    turnOn({ type: true, id: true })
    width(400)
    const { unmount } = render(<Outliner />)
    expect(titles()).toEqual(['Nom', 'Sorte'])
    expect(cell('Lamp', 'id')).toBeNull()
    unmount()

    width(300)
    render(<Outliner />)
    expect(titles()).toEqual(['Nom'])
    expect(cell('Lamp', 'type')).toBeNull()
  })

  it('leaves the name its room before any column', () => {
    const both = { type: true, id: true }
    // The right column the Outliner opens at, 460 px, holds both.
    expect(shownOutlinerColumns(460 / 16, both)).toEqual(['type', 'id'])
    expect(shownOutlinerColumns(28, both)).toEqual(['type'])
    expect(shownOutlinerColumns(20.5, both)).toEqual(['type'])
    expect(shownOutlinerColumns(20, both)).toEqual([])
    // The identifier alone takes the room the kind would have, and its own.
    expect(shownOutlinerColumns(21.5, { type: false, id: true })).toEqual(['id'])
    expect(shownOutlinerColumns(21, { type: false, id: true })).toEqual([])
  })
})
