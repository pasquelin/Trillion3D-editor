// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { SelectField, type SelectOption } from './SelectField'

const OPTIONS: SelectOption<string>[] = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
  { value: 'c', label: 'C', disabled: true, tip: 'Pas encore' },
]

const field = (value: string | null, onChange = vi.fn(), unnamedLabel?: string) => {
  render(
    <SelectField
      label="Couleur"
      value={value}
      options={OPTIONS}
      onChange={onChange}
      unnamedLabel={unnamedLabel}
      scId="material.map"
    />,
  )
  return onChange
}

describe('a select field', () => {
  it('is the native list, named by its line', () => {
    field('a')

    expect(screen.getByLabelText('Couleur')).toBe(screen.getByRole('combobox'))
    expect(screen.getByRole('combobox')).toHaveValue('a')
  })

  it('reports the value picked', () => {
    const onChange = field('a')

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'b' } })

    expect(onChange).toHaveBeenCalledWith('b')
  })

  it('says why a choice is greyed, in its tooltip', () => {
    field('a')

    expect(screen.getByRole('option', { name: 'C' })).toHaveAttribute('title', 'Pas encore')
  })

  it('reads « Multiple Values » where the selection disagrees', () => {
    field(null, vi.fn(), 'Valeurs multiples')

    expect(screen.getByRole('option', { name: 'Valeurs multiples' })).toHaveProperty(
      'selected',
      true,
    )
  })

  it('keeps the handle a script drives the field by', () => {
    field('a')

    expect(document.querySelector('[data-sc="field:material.map"]')).toBe(
      screen.getByRole('combobox'),
    )
  })
})
