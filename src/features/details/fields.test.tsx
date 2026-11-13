// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { currentEditGesture } from '@/core/gesture'
import { i18n } from '@/i18n/i18n'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { ChoiceRow } from './fields'

const HINT = 'Ce que la ligne règle.'

type Preset = 'balanced' | 'custom'

const row = ({
  explained = false,
  blocked,
  onChange = vi.fn(),
}: {
  explained?: boolean
  blocked?: string
  onChange?: (value: Preset) => void
} = {}) => {
  render(
    <ChoiceRow<Preset>
      label="Préréglage"
      hint={HINT}
      value="balanced"
      options={['balanced', 'custom']}
      waiting={['custom']}
      prefix="quality.preset_"
      explained={explained}
      blocked={blocked}
      scId="quality.presetValue"
      onChange={onChange}
    />,
  )
  return onChange
}

/** The row's tooltip, wherever the line puts it. */
const tipOfRow = () =>
  document.querySelector('[data-tooltip-content]')?.getAttribute('data-tooltip-content')

const pick = (value: Preset) =>
  fireEvent.change(screen.getByRole('combobox'), { target: { value } })

describe('a choice row', () => {
  it('lists each value by its word, one waiting greyed, and reports the one picked', () => {
    const onChange = row()

    const options = screen.getAllByRole('option')
    expect(options.map(option => option.textContent)).toEqual([
      i18n.t('quality.preset_balanced'),
      i18n.t('quality.preset_custom'),
    ])
    expect(options.map(option => option.hasAttribute('disabled'))).toEqual([false, true])
    pick('balanced')
    expect(onChange).toHaveBeenCalledWith('balanced')
  })

  it('tips what the row is, and only that unless its values are explained', () => {
    row()

    expect(tipOfRow()).toBe(HINT)
  })

  it('explained, tips what the row is, then what the value in hand does', () => {
    row({ explained: true })

    expect(tipOfRow()).toBe(`${HINT} ${i18n.t('quality.preset_balancedHint')}`)
  })

  it('greyed, says why first, then what the row is, then what the value does', () => {
    row({ explained: true, blocked: 'Ouvrez une scène.' })

    expect(tipOfRow()).toBe(`Ouvrez une scène. ${HINT} ${i18n.t('quality.preset_balancedHint')}`)
  })

  it('makes each pick an undo step of its own', () => {
    const gestures: (number | null)[] = []
    row({ onChange: () => gestures.push(currentEditGesture()) })

    pick('balanced')
    pick('balanced')

    expect(gestures).toHaveLength(2)
    expect(gestures).not.toContain(null)
    expect(gestures[0]).not.toBe(gestures[1])
  })
})
