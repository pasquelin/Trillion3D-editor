// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { LANGUAGES } from '@shared/i18n/languages'
import { TRANSLATIONS } from '@/i18n'
import { ColorField } from './ColorField'
import { tipOf } from './fieldDisabled'
import { NumberField } from './NumberField'
import { RangeField } from './RangeField'
import { SelectField } from './SelectField'
import { SliderField } from './SliderField'
import { TextField } from './TextField'
import { ToggleField } from './ToggleField'
import { VectorField } from './VectorField'

const WHY = 'Activez d’abord le soleil.'
const hint = { 'data-tooltip-content': WHY }

/** The reason under the pointer, on the control itself or on what holds it. */
const reads = (control: Element) =>
  expect(control.closest('[aria-disabled="true"]')?.getAttribute('data-tooltip-content')).toBe(WHY)

const resetIsInert = () => {
  const reset = screen.getByRole('button', { name: /défaut/i })
  expect(reset.getAttribute('aria-disabled') === 'true' || reset.hasAttribute('disabled')).toBe(
    true,
  )
}

describe('a field that waits on another option', () => {
  it('number: greyed, says why, refuses typing, arrows, a drag and its reset', () => {
    const onChange = vi.fn()
    const onGestureStart = vi.fn()
    render(
      <NumberField
        label="Force"
        value={1}
        step={1}
        hint={hint}
        disabled
        onChange={onChange}
        onGestureStart={onGestureStart}
        onReset={() => undefined}
      />,
    )
    const box = screen.getByRole('spinbutton')

    reads(box)
    expect(box.hasAttribute('disabled')).toBe(false)
    fireEvent.change(box, { target: { value: '7' } })
    fireEvent.keyDown(box, { key: 'ArrowUp' })
    fireEvent.pointerDown(box, { pointerId: 1, button: 0, clientX: 100 })
    fireEvent.pointerMove(box, { pointerId: 1, clientX: 120 })
    fireEvent.pointerMove(box, { pointerId: 1, clientX: 160 })
    fireEvent.pointerUp(box, { pointerId: 1, button: 0, clientX: 160 })

    expect(onChange).not.toHaveBeenCalled()
    expect(onGestureStart).not.toHaveBeenCalled()
    resetIsInert()
  })

  it('slider: greyed, says why, refuses a move and its reset', () => {
    const onChange = vi.fn()
    const onGestureStart = vi.fn()
    render(
      <SliderField
        label="Force"
        value={1}
        min={0}
        max={10}
        step={1}
        hint={hint}
        disabled
        onChange={onChange}
        onGestureStart={onGestureStart}
        onReset={() => undefined}
      />,
    )
    const handle = screen.getByRole('slider')

    reads(handle)
    fireEvent.change(handle, { target: { value: '7' } })
    fireEvent.pointerDown(handle)
    fireEvent.keyDown(handle, { key: 'ArrowRight' })

    expect(onChange).not.toHaveBeenCalled()
    expect(onGestureStart).not.toHaveBeenCalled()
    resetIsInert()
  })

  it('range: greyed, says why, refuses both handles and its reset', () => {
    const onChange = vi.fn()
    render(
      <RangeField
        label="Force"
        value={{ min: 1, max: 2 }}
        min={0}
        max={10}
        step={1}
        fromLabel="De"
        toLabel="À"
        hint={hint}
        disabled
        onChange={onChange}
        onReset={() => undefined}
      />,
    )
    const [from, to] = screen.getAllByRole('slider')
    if (!from || !to) throw new Error('two handles')

    reads(from)
    fireEvent.change(from, { target: { value: '0' } })
    fireEvent.change(to, { target: { value: '7' } })

    expect(onChange).not.toHaveBeenCalled()
    resetIsInert()
  })

  it('menu: greyed, says why, opens no list, refuses a choice and its reset', () => {
    const onChange = vi.fn()
    render(
      <SelectField
        label="Force"
        value="a"
        options={[
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B' },
        ]}
        hint={hint}
        disabled
        onChange={onChange}
        resettable
        onReset={() => undefined}
      />,
    )
    const box = screen.getByRole('combobox')

    reads(box)
    expect(box.hasAttribute('disabled')).toBe(false)
    // A press whose default is prevented opens no native list; `fireEvent` answers `false` then.
    expect(fireEvent.mouseDown(box)).toBe(false)
    expect(fireEvent.keyDown(box, { key: 'ArrowDown' })).toBe(false)
    fireEvent.change(box, { target: { value: 'b' } })

    expect(onChange).not.toHaveBeenCalled()
    resetIsInert()
  })

  it('menu with pictures: greyed, says why, opens no list', () => {
    render(
      <SelectField
        label="Force"
        value="a"
        options={[{ value: 'a', label: 'A', picture: <i /> }]}
        hint={hint}
        disabled
        onChange={() => undefined}
      />,
    )
    const box = screen.getByRole('button', { name: /A/ })

    reads(box)
    fireEvent.click(box)

    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('colour: greyed, says why, opens no picker and refuses a colour and its reset', () => {
    const onChange = vi.fn()
    const onGestureStart = vi.fn()
    render(
      <ColorField
        label="Force"
        value="#ff0000"
        hint={hint}
        disabled
        onChange={onChange}
        onGestureStart={onGestureStart}
        onReset={() => undefined}
      />,
    )
    const swatch = screen.getByLabelText('Force', { selector: 'input' })

    reads(swatch)
    expect(fireEvent.click(swatch)).toBe(false)
    fireEvent.pointerDown(swatch)
    fireEvent.change(swatch, { target: { value: '#00ff00' } })

    expect(onChange).not.toHaveBeenCalled()
    expect(onGestureStart).not.toHaveBeenCalled()
    resetIsInert()
  })

  it('text: greyed, says why, refuses typing and its reset', () => {
    const onChange = vi.fn()
    render(
      <TextField
        label="Force"
        value="un"
        hint={hint}
        disabled
        onChange={onChange}
        onReset={() => undefined}
      />,
    )
    const box = screen.getByRole('textbox')

    reads(box)
    expect(box.hasAttribute('readonly')).toBe(true)
    fireEvent.change(box, { target: { value: 'deux' } })

    expect(onChange).not.toHaveBeenCalled()
    resetIsInert()
  })

  it('switch: greyed, says why, refuses a click on the box or its name', () => {
    const onChange = vi.fn()
    render(<ToggleField label="Force" value={false} hint={hint} disabled onChange={onChange} />)
    const box = screen.getByRole('checkbox')

    reads(box)
    fireEvent.click(box)
    fireEvent.click(screen.getByText('Force'))

    expect(onChange).not.toHaveBeenCalled()
  })

  it('vector: each axis greyed and saying why, the whole and each axis refusing a reset', () => {
    const onChange = vi.fn()
    render(
      <VectorField
        label="Force"
        value={{ x: 1, y: 2, z: 3 }}
        defaults={{ x: 0, y: 0, z: 0 }}
        hint={hint}
        disabled
        onChange={onChange}
      />,
    )
    const boxes = screen.getAllByRole('spinbutton')

    expect(boxes).toHaveLength(3)
    boxes.forEach(reads)
    boxes.forEach(box => fireEvent.change(box, { target: { value: '9' } }))

    expect(onChange).not.toHaveBeenCalled()
    resetIsInert()
  })
})

describe('the tooltip of a row that waits', () => {
  const said = (hint: string | undefined, blocked?: string) =>
    tipOf(hint, blocked)?.['data-tooltip-content']

  it('reads the reason, then the hint, as two sentences', () => {
    expect(said('Des nuages en volume', WHY)).toBe(`${WHY} Des nuages en volume`)
  })

  // Written without its stop, the reason ran into the hint: « … Atmosphère Des nuages … ».
  it.each(LANGUAGES.map(language => language.code))(
    'finds the stop of a part’s reason written in its text: %s',
    code => {
      for (const reason of Object.values(TRANSLATIONS[code].details.settings.skyPartNeeds))
        expect(reason).toMatch(/[.!?…。！？।؟]$/u)
    },
  )

  it('leaves a lone reason or a lone hint as written', () => {
    expect(said(undefined, 'Activez d’abord l’atmosphère')).toBe('Activez d’abord l’atmosphère')
    expect(said('Des nuages en volume')).toBe('Des nuages en volume')
    expect(tipOf(undefined)).toBeUndefined()
  })
})
