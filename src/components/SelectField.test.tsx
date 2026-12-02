// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { mdiAirplaneTakeoff, mdiCarOutline, mdiEyeOutline } from '@mdi/js'
import { fieldColumnsOf } from '@/testing/fieldColumns-fixtures'
import { FieldColumns, FieldGlyph } from './FieldColumns'
import { FIELD_DISABLED } from './fieldDisabled'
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

  it('lays out no glyph nor tools of its own where it stands alone', () => {
    field('a')

    expect(fieldColumnsOf(screen.getByRole('combobox'))).toBeNull()
  })

  // Among asset fields: the glyph of the choice in the glyph's box, then the list to the end of the
  // control zone: it has no tools, so no room for them.
  it('takes the asset fields’ columns where it has a glyph for its choices', () => {
    render(
      <SelectField
        label="Couleur"
        value="a"
        options={OPTIONS}
        onChange={vi.fn()}
        glyphOf={value => (value === 'a' ? mdiEyeOutline : undefined)}
      />,
    )

    expect(fieldColumnsOf(screen.getByRole('combobox'))).toEqual({
      glyph: mdiEyeOutline,
      quiet: false,
      tools: false,
    })
  })
})

describe('a select field among asset fields', () => {
  const GLYPHS: Record<string, string> = { a: mdiCarOutline, z: mdiAirplaneTakeoff }
  const glyphed = (value: string | null, more: { disabled?: boolean } = {}) => {
    render(
      <SelectField
        label="Couleur"
        value={value}
        options={OPTIONS}
        unnamedLabel="Aucun"
        onChange={vi.fn()}
        glyphOf={held => (held === null ? mdiCarOutline : GLYPHS[held])}
        {...more}
      />,
    )
    return screen.getByRole('combobox')
  }

  // As an empty asset field: the glyph of what it would hold, in the quiet ink — never a hole,
  // never the full glyph that would say a choice is held.
  it('wears its glyph quiet while it names no choice', () => {
    expect(fieldColumnsOf(glyphed(null))).toEqual({
      glyph: mdiCarOutline,
      quiet: true,
      tools: false,
    })
  })

  // A value it holds but no longer offers keeps its glyph, quiet as the « — » it reads.
  it('wears the glyph of a value held it does not offer, quiet', () => {
    expect(fieldColumnsOf(glyphed('z'))).toEqual({
      glyph: mdiAirplaneTakeoff,
      quiet: true,
      tools: false,
    })
  })

  // Without a word of its own for it, a value no longer offered is no more held in full.
  it('wears the glyph of a value it does not offer quiet, though it has no word for it', () => {
    render(
      <SelectField
        label="Couleur"
        value="z"
        options={OPTIONS}
        onChange={vi.fn()}
        glyphOf={held => (held === null ? mdiCarOutline : GLYPHS[held])}
      />,
    )

    expect(fieldColumnsOf(screen.getByRole('combobox'))).toEqual({
      glyph: mdiAirplaneTakeoff,
      quiet: true,
      tools: false,
    })
  })

  // Columns are read on the control's own line: a box laid out around that line is not its own.
  it('reads no columns of a box around its line', () => {
    render(
      <FieldColumns glyph={<FieldGlyph icon={mdiEyeOutline} />}>
        <SelectField label="Couleur" value="a" options={OPTIONS} onChange={vi.fn()} />
      </FieldColumns>,
    )

    expect(fieldColumnsOf(screen.getByRole('combobox'))).toBeNull()
  })

  it('greys its glyph with its list', () => {
    const glyph = glyphed('a', { disabled: true })
      .closest('[data-field-columns]')
      ?.querySelector('[data-field-glyph]')

    expect(glyph).toHaveClass(...FIELD_DISABLED.split(' '))
  })
})
