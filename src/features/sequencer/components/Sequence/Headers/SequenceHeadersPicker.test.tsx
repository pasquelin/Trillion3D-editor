// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { mdiPlus } from '@mdi/js'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { SequenceHeadersPicker } from './SequenceHeadersPicker'

const item = (key: string) => ({ key, label: key, hint: `${key} hint` })

/** A menu opens from two rows: with one file offered, the press has to take that file. */
describe('SequenceHeadersPicker', () => {
  it('takes the one file offered on a press', async () => {
    const onPick = vi.fn()
    render(
      <SequenceHeadersPicker
        icon={mdiPlus}
        label="Add"
        description="Adds a file"
        items={[item('only')]}
        onPick={onPick}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith('only')
  })

  it('still opens a menu over several files, and takes none on the press', async () => {
    const onPick = vi.fn()
    render(
      <SequenceHeadersPicker
        icon={mdiPlus}
        label="Add"
        description="Adds a file"
        items={[item('one'), item('two')]}
        onPick={onPick}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(onPick).not.toHaveBeenCalled()
    expect(screen.getByRole('menuitem', { name: 'two' })).toBeTruthy()
  })
})

/** `count` rows, the first `taken` of them taken, half of them under each of two groups. */
const rows = (count: number, taken = 0) =>
  Array.from({ length: count }, (_, at) => ({
    key: `row${at}`,
    label: at % 2 ? `Lumière ${at}` : `Couleur ${at}`,
    hint: `row ${at} hint`,
    group: at < count / 2 ? 'Acteur' : 'Objet',
    ...(at < taken ? { taken: 'Déjà là.' } : {}),
  }))

const picker = (items: ReturnType<typeof rows>, onPick = vi.fn()) => {
  render(
    <SequenceHeadersPicker
      icon={mdiPlus}
      label="Ajouter une piste"
      description="Ajoute une piste"
      items={items}
      onPick={onPick}
    />,
  )
  return onPick
}

const open = () => userEvent.click(screen.getByRole('button', { name: 'Ajouter une piste' }))

// jsdom lays nothing out: the lit row is kept in sight by a call it does not implement.
Element.prototype.scrollIntoView ??= () => {}

describe('a header’s menu by groups, its taken rows greyed', () => {
  it('lists its rows under their group’s words, a taken one greyed, its tip saying why first', async () => {
    const onPick = picker(rows(4, 1))
    await open()
    expect(screen.getByText('Acteur')).toBeTruthy()
    expect(screen.getByText('Objet')).toBeTruthy()
    const taken = screen.getByRole('menuitem', { name: 'Couleur 0' })
    expect(taken.getAttribute('aria-disabled')).toBe('true')
    expect(taken.getAttribute('data-tooltip-content')).toBe('Déjà là. row 0 hint')
    await userEvent.click(taken)
    expect(onPick).not.toHaveBeenCalled()
  })

  it('greys the button when every row is taken', () => {
    picker(rows(3, 3))
    const button = screen.getByRole('button', { name: 'Ajouter une piste' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
  })

  // A light's whole table is a hundred settings: the words typed find one faster than the eye.
  it('opens a long menu on a search that keeps the rows of the words typed, under their group', async () => {
    const onPick = picker(rows(30, 1))
    await open()
    const search = screen.getByRole('searchbox')
    expect(document.activeElement).toBe(search)
    await userEvent.type(search, 'lumiere 2')
    const found = screen.getAllByRole('menuitem').map(row => row.textContent)
    expect(found).toEqual(['Lumière 21', 'Lumière 23', 'Lumière 25', 'Lumière 27', 'Lumière 29'])
    expect(screen.queryByText('Acteur')).toBeNull()
    expect(screen.getByText('Objet')).toBeTruthy()
    // The arrows move the lit row, Enter lays it.
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(onPick).toHaveBeenCalledExactlyOnceWith('row23')
  })

  it('never lights a taken row: Enter lays the first one free', async () => {
    const onPick = picker(rows(30, 2))
    await open()
    await userEvent.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledExactlyOnceWith('row2')
  })

  it('says when the words typed find nothing', async () => {
    picker(rows(30))
    await open()
    await userEvent.type(screen.getByRole('searchbox'), 'zzz')
    expect(screen.queryAllByRole('menuitem')).toEqual([])
    expect(screen.getByText('Rien de ce nom')).toBeTruthy()
  })
})
