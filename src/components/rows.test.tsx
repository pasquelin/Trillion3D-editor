// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { currentEditGesture } from '@/core/gesture'
import { i18n } from '@/i18n/i18n'
import { fireEvent, render, screen, tips } from '@/testing/library-fixtures'
import { ChoiceRow } from './rows'

const HINT = 'Ce que la ligne règle.'

type Preset = 'balanced' | 'custom'

const row = ({
  explained = false,
  blocked,
  onChange = vi.fn(),
  onReset,
  unnamedLabel,
}: {
  explained?: boolean
  blocked?: string
  onChange?: (value: Preset) => void
  onReset?: () => void
  /** Several edited together disagree: no value in hand, the row says so. */
  unnamedLabel?: string
} = {}) => {
  const held: { value: Preset } | { value: null; unnamedLabel: string } =
    unnamedLabel === undefined ? { value: 'balanced' } : { value: null, unnamedLabel }
  render(
    <ChoiceRow<Preset>
      label="Préréglage"
      hint={HINT}
      {...held}
      options={['balanced', 'custom']}
      waiting={['custom']}
      prefix="quality.preset_"
      explained={explained}
      blocked={blocked}
      resettable={onReset !== undefined}
      onReset={onReset}
      scId="quality.presetValue"
      onChange={onChange}
    />,
  )
  return onChange
}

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

    expect(tips()).toEqual([HINT])
  })

  it('explained, tips what the row is, then what the value in hand does', () => {
    row({ explained: true })

    expect(tips()).toEqual([`${HINT} ${i18n.t('quality.preset_balancedHint')}`])
  })

  it('greyed, says why first, then what the row is, then what the value does', () => {
    row({ explained: true, blocked: 'Ouvrez une scène.' })

    // Greyed, the reason sits on the line and on its control alike.
    expect(new Set(tips())).toEqual(
      new Set([`Ouvrez une scène. ${HINT} ${i18n.t('quality.preset_balancedHint')}`]),
    )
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

  it('puts the value back with its reset, each reset an undo step of its own', () => {
    const gestures: (number | null)[] = []
    row({ onReset: () => gestures.push(currentEditGesture()) })
    const reset = screen.getByRole('button', { name: i18n.t('inspector.reset') })

    fireEvent.click(reset)
    fireEvent.click(reset)

    expect(gestures).toHaveLength(2)
    expect(gestures).not.toContain(null)
    expect(gestures[0]).not.toBe(gestures[1])
  })

  it('draws no reset unless asked for one', () => {
    row()

    expect(screen.queryByRole('button', { name: i18n.t('inspector.reset') })).toBeNull()
  })

  it('says what several edited together hold when they disagree, and tips no value', () => {
    row({ explained: true, unnamedLabel: 'Valeurs multiples' })

    expect(screen.getByRole('combobox')).toHaveProperty('value', '')
    expect(screen.getAllByRole('option')[0]?.textContent).toBe('Valeurs multiples')
    expect(tips()).toEqual([HINT])
  })
})
