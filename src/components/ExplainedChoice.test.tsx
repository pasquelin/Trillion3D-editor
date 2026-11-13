// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { ExplainedChoice } from './ExplainedChoice'

const HINT = 'Ce que la ligne règle.'

const row = (value: 'balanced' | 'custom', blocked?: string, onChange = vi.fn()) => {
  render(
    <ExplainedChoice
      label="Préréglage"
      hint={HINT}
      value={value}
      values={['balanced', 'custom']}
      waiting={['custom']}
      prefix="quality.preset_"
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

describe('an explained choice', () => {
  it('lists each value by its word, one waiting greyed, and reports the one picked', () => {
    const onChange = row('balanced')

    const options = screen.getAllByRole('option')
    expect(options.map(option => option.textContent)).toEqual([
      i18n.t('quality.preset_balanced'),
      i18n.t('quality.preset_custom'),
    ])
    expect(options.map(option => option.hasAttribute('disabled'))).toEqual([false, true])
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'balanced' } })
    expect(onChange).toHaveBeenCalledWith('balanced')
  })

  it('tips what the row is, then what the value in hand does', () => {
    row('balanced')

    expect(tipOfRow()).toBe(`${HINT} ${i18n.t('quality.preset_balancedHint')}`)
  })

  it('greyed, says why first', () => {
    row('balanced', 'Ouvrez une scène.')

    expect(tipOfRow()).toContain('Ouvrez une scène.')
    expect(tipOfRow()?.indexOf('Ouvrez une scène.')).toBeLessThan(tipOfRow()?.indexOf(HINT) ?? -1)
  })
})
