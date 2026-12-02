// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { currentEditGesture, type EditGesture } from '@/core/gesture'
import { i18n } from '@/i18n/i18n'
import { mdiEyeOutline, mdiFloorPlan } from '@mdi/js'
import { fieldColumnsOf } from '@/testing/fieldColumns-fixtures'
import { fireEvent, render, screen, tips } from '@/testing/library-fixtures'
import { UNCHOSEN } from './panelStyles'
import { ChoiceRow, NumberRow } from './rows'

const HINT = 'Ce que la ligne règle.'

type Preset = 'balanced' | 'custom'

const row = ({
  value = 'balanced',
  options = ['balanced', 'custom'],
  explained = false,
  blocked,
  onChange = vi.fn(),
  onReset,
  mixed,
}: {
  value?: Preset
  options?: Preset[]
  explained?: boolean
  blocked?: string
  onChange?: (value: Preset) => void
  onReset?: () => void
  /** Several edited together disagree: no value in hand, the row says so. */
  mixed?: boolean
} = {}) => {
  render(
    <ChoiceRow<Preset>
      label="Préréglage"
      hint={HINT}
      value={value}
      mixed={mixed}
      options={options}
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

const clickReset = () =>
  fireEvent.click(screen.getByRole('button', { name: i18n.t('inspector.reset') }))

/** Two clicks of a row, each its own undo step: a gesture each, never none, never the one before.
 *  `draw` draws the row reporting to `record`, and answers the click. */
function expectOwnSteps(draw: (record: () => void) => () => void) {
  const gestures: (EditGesture | null)[] = []
  const click = draw(() => gestures.push(currentEditGesture()))

  click()
  click()

  expect(gestures).toHaveLength(2)
  expect(gestures).not.toContain(null)
  expect(gestures[0]).not.toBe(gestures[1])
}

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

  it.each([
    [
      'each pick',
      (record: () => void) => {
        row({ onChange: record })
        return () => pick('balanced')
      },
    ],
    [
      'each reset',
      (record: () => void) => {
        row({ onReset: record })
        return clickReset
      },
    ],
  ])('makes %s an undo step of its own', (_, draw) => expectOwnSteps(draw))

  it('draws no reset unless asked for one', () => {
    row()

    expect(screen.queryByRole('button', { name: i18n.t('inspector.reset') })).toBeNull()
  })

  it('says what several edited together hold when they disagree, and tips no value', () => {
    row({ explained: true, mixed: true })

    expect(screen.getByRole('combobox')).toHaveProperty('value', '')
    expect(screen.getAllByRole('option')[0]?.textContent).toBe(i18n.t('details.multipleValues'))
    expect(tips()).toEqual([HINT])
  })

  // An older file's value, or one only an agent gives: kept, and named by nothing.
  it('names no value it does not list, and tips none', () => {
    row({ value: 'custom', options: ['balanced'], explained: true })

    expect(screen.getByRole('combobox')).toHaveProperty('value', '')
    expect(screen.getAllByRole('option')[0]?.textContent).toBe(UNCHOSEN)
    expect(tips()).toEqual([HINT])
  })
})

describe('a choice row among asset fields', () => {
  // Their glyph's column, and no tools' room: a list has no tools, it runs to the zone's end.
  const GLYPHS: Record<Preset, string> = { balanced: mdiEyeOutline, custom: mdiFloorPlan }
  const PRESETS: Preset[] = ['balanced', 'custom']

  it.each(PRESETS)('shows the glyph of %s, in their columns', value => {
    render(
      <ChoiceRow<Preset>
        label="Préréglage"
        value={value}
        options={PRESETS}
        prefix="quality.preset_"
        glyphs={GLYPHS}
        scId="quality.presetValue"
        onChange={vi.fn()}
      />,
    )

    expect(fieldColumnsOf(screen.getByRole('combobox'))).toEqual({
      glyph: GLYPHS[value],
      quiet: false,
      tools: false,
    })
  })

  // A mode a switched-off module no longer offers: still held, so still its glyph, never a hole.
  it('keeps the glyph of a value it holds but no longer offers', () => {
    render(
      <ChoiceRow<Preset>
        label="Préréglage"
        value="custom"
        options={['balanced']}
        prefix="quality.preset_"
        glyphs={GLYPHS}
        scId="quality.presetValue"
        onChange={vi.fn()}
      />,
    )

    expect(fieldColumnsOf(screen.getByRole('combobox'))).toEqual({
      glyph: GLYPHS.custom,
      quiet: true,
      tools: false,
    })
  })
  // Several edited together disagree: the leading one's glyph, quiet, never an empty box.
  it('draws the leading value’s glyph, quiet, while several disagree', () => {
    render(
      <ChoiceRow<Preset>
        label="Préréglage"
        value="custom"
        mixed
        options={PRESETS}
        prefix="quality.preset_"
        glyphs={GLYPHS}
        scId="quality.presetValue"
        onChange={vi.fn()}
      />,
    )

    expect(fieldColumnsOf(screen.getByRole('combobox'))).toEqual({
      glyph: GLYPHS.custom,
      quiet: true,
      tools: false,
    })
  })
})

describe('a number row', () => {
  it('makes each reset an undo step of its own', () =>
    expectOwnSteps(record => {
      render(
        <NumberRow label="Rayon" value={2} fallback={1} scId="test.radius" onChange={record} />,
      )
      return clickReset
    }))
})
