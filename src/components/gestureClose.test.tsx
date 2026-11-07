// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render } from '@/testing/library-fixtures'
import { ColorField } from './ColorField'
import { NumberField } from './NumberField'
import { RangeField } from './RangeField'
import { SliderField } from './SliderField'
import { TextField } from './TextField'

/** A field greyed while a hand holds it: the gesture it opened is closed all the same, or the
 *  edits that follow, unrelated, would merge into one undo step. */
describe('closing a gesture does not depend on the field being enabled', () => {
  const start = vi.fn()
  const end = vi.fn()
  const gesture = { onGestureStart: start, onGestureEnd: end }

  it.each([
    [
      'NumberField',
      (disabled: boolean) => (
        <NumberField label="N" value={1} onChange={() => {}} disabled={disabled} {...gesture} />
      ),
      (root: HTMLElement) => root.querySelector<HTMLInputElement>('input'),
      'focus',
    ],
    [
      'TextField',
      (disabled: boolean) => (
        <TextField label="T" value="a" onChange={() => {}} disabled={disabled} {...gesture} />
      ),
      (root: HTMLElement) => root.querySelector<HTMLInputElement>('input'),
      'focus',
    ],
    [
      'ColorField',
      (disabled: boolean) => (
        <ColorField
          label="C"
          value="#ffffff"
          onChange={() => {}}
          disabled={disabled}
          {...gesture}
        />
      ),
      (root: HTMLElement) => root.querySelector<HTMLInputElement>('input[type="color"]'),
      'pointerDown',
    ],
  ] as const)('%s', (_name, draw, find, opening) => {
    start.mockClear()
    end.mockClear()
    const { container, rerender } = render(draw(false))
    const target = find(container)
    if (!target) throw new Error('no input')
    if (opening === 'focus') act(() => target.focus())
    else {
      fireEvent.pointerDown(target)
      act(() => target.focus())
    }
    expect(start).toHaveBeenCalledOnce()
    rerender(draw(true))
    act(() => (find(container) ?? target).blur())
    expect(end).toHaveBeenCalledOnce()
  })

  it.each([
    [
      'SliderField',
      (disabled: boolean) => (
        <SliderField
          label="S"
          value={1}
          min={0}
          max={2}
          step={1}
          onChange={() => {}}
          disabled={disabled}
          {...gesture}
        />
      ),
    ],
    [
      'RangeField',
      (disabled: boolean) => (
        <RangeField
          label="R"
          value={{ min: 0, max: 1 }}
          min={0}
          max={2}
          step={1}
          fromLabel="a"
          toLabel="b"
          onChange={() => {}}
          disabled={disabled}
          {...gesture}
        />
      ),
    ],
  ] as const)('%s, greyed between pointer down and up', (_name, draw) => {
    start.mockClear()
    end.mockClear()
    const { container, rerender } = render(draw(false))
    const handle = () => container.querySelector('[role="slider"], input[type="range"]')
    const first = handle()
    if (!first) throw new Error('no handle')
    fireEvent.pointerDown(first)
    expect(start).toHaveBeenCalledOnce()
    rerender(draw(true))
    fireEvent.pointerUp(handle() ?? first)
    expect(end).toHaveBeenCalledOnce()
  })
})
