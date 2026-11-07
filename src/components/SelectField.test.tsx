// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { SelectField, type SelectOption } from './SelectField'

const LONG = 'asset_bNhRTUzyo7ohFHQZ8uR7kUNQ.png'

const pictured: SelectOption<string>[] = [
  { value: '', label: 'Aucune' },
  {
    value: `Images/${LONG}`,
    label: LONG,
    picture: <img alt="" data-testid="picture" />,
    tip: `Images/${LONG}`,
  },
  { value: 'Images/gone.png', label: 'Introuvable', disabled: true },
]

const field = (options: SelectOption<string>[], value: string | null, onChange = vi.fn()) => {
  render(<SelectField label="Couleur" value={value} options={options} onChange={onChange} />)
  return onChange
}

describe('a list without a picture', () => {
  it('stays the native list', () => {
    field([{ value: 'a', label: 'A' }], 'a')

    expect(screen.getByRole('combobox')).toHaveValue('a')
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

describe('a list with pictures', () => {
  it('names what is chosen, under the same label, and shows no list until asked', () => {
    field(pictured, `Images/${LONG}`)

    const opener = screen.getByLabelText('Couleur')
    expect(opener).toHaveTextContent(LONG)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('opens under the field, each file beside its picture, the empty choice among them', () => {
    field(pictured, '')

    fireEvent.click(screen.getByLabelText('Couleur'))

    const rows = screen.getAllByRole('menuitemradio')
    expect(rows.map(row => row.textContent)).toEqual(['Aucune', LONG, 'Introuvable'])
    expect(screen.getByTestId('picture').closest('[role="menuitemradio"]')).toBe(rows[1])
    // Rows without a file keep the column their words line up on.
    expect(rows[0]?.querySelector('[data-menu-picture]')).not.toBeNull()
  })

  it('ticks what is chosen and takes a pick, then closes', () => {
    const onChange = field(pictured, '')

    fireEvent.click(screen.getByLabelText('Couleur'))
    expect(screen.getAllByRole('menuitemradio')[0]).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByText(LONG))

    expect(onChange).toHaveBeenCalledWith(`Images/${LONG}`)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('refuses a greyed choice', () => {
    const onChange = field(pictured, '')

    fireEvent.click(screen.getByLabelText('Couleur'))
    fireEvent.click(screen.getByText('Introuvable'))

    expect(onChange).not.toHaveBeenCalled()
  })

  it('cuts a long name and gives its whole path in the tooltip, closed and open', () => {
    field(pictured, `Images/${LONG}`)

    const opener = screen.getByLabelText('Couleur')
    expect(opener).toHaveAttribute('data-tooltip-content', `Images/${LONG}`)
    expect(opener.querySelector('.truncate')).toHaveTextContent(LONG)

    fireEvent.click(opener)
    const row = screen.getAllByRole('menuitemradio')[1]
    expect(row).toHaveAttribute('data-tooltip-content', `Images/${LONG}`)
    expect(row?.querySelector('.truncate')).toHaveTextContent(LONG)
  })

  it('reads « Multiple Values » where the selection disagrees', () => {
    render(
      <SelectField
        label="Couleur"
        value={null}
        unnamedLabel="Valeurs multiples"
        options={pictured}
        onChange={() => {}}
      />,
    )

    expect(screen.getByLabelText('Couleur')).toHaveTextContent('Valeurs multiples')
  })

  it('keeps the handle a script drives the field by', () => {
    render(
      <SelectField
        label="Couleur"
        value=""
        options={pictured}
        onChange={() => {}}
        scId="material.map"
      />,
    )

    expect(document.querySelector('[data-sc="field:material.map"]')).toBe(
      screen.getByLabelText('Couleur'),
    )
  })
})
