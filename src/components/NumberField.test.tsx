// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { NumberField } from './NumberField'

function field(layout?: 'row') {
  const onChange = vi.fn()
  const onGestureStart = vi.fn()
  render(
    <NumberField
      label="Largeur"
      value={1}
      step={1}
      layout={layout}
      onChange={onChange}
      onGestureStart={onGestureStart}
      onReset={() => {}}
    />,
  )
  return { onChange, onGestureStart }
}

/** Drags from `from` 40 px to the right, as a pointer does. */
function drag(from: Element) {
  fireEvent.pointerDown(from, { pointerId: 1, button: 0, clientX: 100 })
  fireEvent.pointerMove(from, { pointerId: 1, clientX: 110 })
  fireEvent.pointerMove(from, { pointerId: 1, clientX: 140 })
  fireEvent.pointerUp(from, { pointerId: 1, button: 0, clientX: 140 })
}

/** A name only names: a press aimed at its tooltip must never change a value. */
describe('NumberField', () => {
  it('greys a value that follows others until it is typed', () => {
    render(<NumberField label="Regroupés" value={602} step={1} follows onChange={() => {}} />)
    const box = screen.getByRole('spinbutton')
    expect(box.className).toContain('text-muted')

    fireEvent.change(box, { target: { value: '650' } })
    expect(box.className).not.toContain('text-muted')
  })

  it('reads a value of its own as typed', () => {
    render(<NumberField label="Regroupés" value={650} step={1} onChange={() => {}} />)
    expect(screen.getByRole('spinbutton').className).not.toContain('text-muted')
  })

  it('changes nothing when its name is dragged', () => {
    const { onChange, onGestureStart } = field('row')
    drag(screen.getByText('Largeur'))
    expect(onChange).not.toHaveBeenCalled()
    expect(onGestureStart).not.toHaveBeenCalled()
  })

  it('changes nothing when an axis letter is dragged', () => {
    const { onChange } = field()
    drag(screen.getByText('Largeur'))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('still changes its value when the field itself is dragged', () => {
    const { onChange, onGestureStart } = field('row')
    drag(screen.getByRole('spinbutton'))
    expect(onGestureStart).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalled()
  })

  it('does nothing on an arrow key while the field is unset', () => {
    const onChange = vi.fn()
    render(<NumberField label="Masse" value={1} step={1} unset onChange={onChange} />)
    fireEvent.keyDown(screen.getByRole('spinbutton'), { key: 'ArrowUp' })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('keeps a value typed off its notch only where it is told to, the arrows still on it', () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <NumberField label="Rayon" value={2} step={1} exactTyping onChange={onChange} />,
    )
    const box = screen.getByRole('spinbutton')
    fireEvent.change(box, { target: { value: '0.45' } })
    expect(onChange).toHaveBeenLastCalledWith(0.45)
    fireEvent.keyDown(box, { key: 'ArrowUp' })
    expect(onChange).toHaveBeenLastCalledWith(3)

    // A count: what is typed lands on its notch.
    rerender(<NumberField label="Rayon" value={2} step={1} onChange={onChange} />)
    fireEvent.change(box, { target: { value: '0.45' } })
    expect(onChange).toHaveBeenLastCalledWith(0)
  })
})
