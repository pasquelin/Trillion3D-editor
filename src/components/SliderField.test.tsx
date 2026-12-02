// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { useWriteOnRelease } from '@/hooks/useWriteOnRelease'
import { RangeField } from './RangeField'
import { SliderField } from './SliderField'

const WHY = 'Activez d’abord le soleil.'

/** The box the slider is drawn in, laid 200 px wide from x = 100, as a browser would measure it. */
function boxOf(slider: Element): HTMLElement {
  const box = slider.closest<HTMLElement>('[data-slider-box]')
  if (!box) throw new Error('no box')
  box.getBoundingClientRect = () => new DOMRect(100, 0, 200, 24)
  return box
}

const press = (box: Element, x: number) =>
  fireEvent.pointerDown(box, { pointerId: 1, button: 0, clientX: x })
const move = (box: Element, x: number) => fireEvent.pointerMove(box, { pointerId: 1, clientX: x })
const lift = (box: Element, x: number) =>
  fireEvent.pointerUp(box, { pointerId: 1, button: 0, clientX: x })

/** The part of the box that shows the value's share. */
const fillOf = (box: Element) => box.querySelector<HTMLElement>('[data-slider-fill]')

function drawn(props: Partial<Parameters<typeof SliderField>[0]> = {}) {
  const onChange = vi.fn()
  const onGestureStart = vi.fn()
  const onGestureEnd = vi.fn()
  const view = render(
    <SliderField
      label="Échelle"
      value={40}
      min={0}
      max={200}
      step={1}
      onChange={onChange}
      onGestureStart={onGestureStart}
      onGestureEnd={onGestureEnd}
      {...props}
    />,
  )
  const slider = screen.getByRole('slider', { name: 'Échelle' })
  return { ...view, slider, box: boxOf(slider), onChange, onGestureStart, onGestureEnd }
}

describe('a slider row', () => {
  it('is one box holding the value, its fill the value’s share, and nothing else', () => {
    const { container, box, slider } = drawn()

    expect(container.querySelectorAll('input')).toHaveLength(0)
    expect(container.querySelectorAll('.input')).toHaveLength(1)
    expect(box.textContent).toBe('40')
    expect(fillOf(box)?.style.insetInlineStart).toBe('0%')
    expect(fillOf(box)?.style.inlineSize).toBe('20%')
    expect(slider.getAttribute('aria-valuemin')).toBe('0')
    expect(slider.getAttribute('aria-valuemax')).toBe('200')
    expect(slider.getAttribute('aria-valuenow')).toBe('40')
    expect(slider.getAttribute('aria-valuetext')).toBe('40')
    expect(slider.getAttribute('tabindex')).toBe('0')
  })

  it('follows the pointer’s place in the box, shown live and written once on release', async () => {
    const write = vi.fn()
    function Harness() {
      const writes = useWriteOnRelease(40, write)
      return <SliderField label="Échelle" min={0} max={200} step={1} {...writes} />
    }
    render(<Harness />)
    const slider = () => screen.getByRole('slider')
    const box = boxOf(slider())

    press(box, 150)
    move(box, 160)
    expect(slider().getAttribute('aria-valuenow')).toBe('60')
    move(box, 250.4)
    expect(slider().getAttribute('aria-valuenow')).toBe('150')
    expect(fillOf(box)?.style.inlineSize).toBe('75%')
    move(box, 900)
    expect(slider().getAttribute('aria-valuenow')).toBe('200')
    move(box, 250)
    expect(write).not.toHaveBeenCalled()
    await act(async () => void lift(box, 250))

    expect(write).toHaveBeenCalledOnce()
    expect(write).toHaveBeenCalledWith(150)
  })

  // A second finger or a pen landing mid-drag reopened the gesture: what the first had dragged to
  // stayed on screen and was never written.
  it('writes what a drag reached though a second pointer presses meanwhile', async () => {
    const write = vi.fn()
    function Harness() {
      const writes = useWriteOnRelease(40, write)
      return <SliderField label="Échelle" min={0} max={200} step={1} {...writes} />
    }
    render(<Harness />)
    const box = boxOf(screen.getByRole('slider'))

    press(box, 150)
    move(box, 250)
    fireEvent.pointerDown(box, { pointerId: 2, button: 0, clientX: 120 })
    await act(async () => void lift(box, 250))
    await act(async () => void fireEvent.pointerUp(box, { pointerId: 2, button: 0, clientX: 120 }))

    expect(write).toHaveBeenCalledExactlyOnceWith(150)
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('takes a new press once the platform took a drag’s pointer back without a release', () => {
    const { box, onChange } = drawn()

    press(box, 150)
    act(() => {
      const lost = Object.assign(new Event('lostpointercapture', { bubbles: true }), {
        pointerId: 1,
      })
      box.dispatchEvent(lost)
    })
    fireEvent.pointerDown(box, { pointerId: 2, button: 0, clientX: 150 })
    fireEvent.pointerMove(box, { pointerId: 2, clientX: 250 })

    expect(onChange).toHaveBeenLastCalledWith(150)
  })

  // An arrow held while the focus leaves (a click elsewhere, Tab) has its key-up land elsewhere:
  // the run must still close, or the value it stepped to is shown and never written.
  it('closes a held arrow’s run when the focus leaves before the key is let go', async () => {
    const write = vi.fn()
    function Harness() {
      const writes = useWriteOnRelease(40, write)
      return <SliderField label="Échelle" min={0} max={200} step={1} {...writes} />
    }
    render(<Harness />)
    const slider = screen.getByRole('slider')
    slider.focus()

    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    fireEvent.keyDown(slider, { key: 'ArrowRight', repeat: true })
    await act(async () => slider.blur())

    expect(write).toHaveBeenCalledExactlyOnceWith(42)
    fireEvent.keyUp(document.body, { key: 'ArrowRight' })
    expect(write).toHaveBeenCalledOnce()
  })

  it('turns into a text field on a click without moving: Enter writes, clamped; Escape does not', () => {
    const { box, onChange, onGestureStart, onGestureEnd } = drawn()

    press(box, 150)
    move(box, 151)
    lift(box, 151)
    const typed = screen.getByRole('textbox', { name: 'Échelle' })
    if (!(typed instanceof HTMLInputElement)) throw new Error('no text field')
    expect(document.activeElement).toBe(typed)
    expect(typed.value).toBe('40')
    expect([typed.selectionStart, typed.selectionEnd]).toEqual([0, 2])
    expect(onChange).not.toHaveBeenCalled()

    fireEvent.change(typed, { target: { value: '75' } })
    fireEvent.keyDown(typed, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledExactlyOnceWith(75)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('slider'))
    // The typed value is one gesture, as an arrow is: one undo step, one write.
    expect(onGestureStart).toHaveBeenCalledTimes(2)
    expect(onGestureEnd).toHaveBeenCalledTimes(2)

    press(box, 150)
    lift(box, 150)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '999' } })
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith(200)

    onChange.mockClear()
    press(box, 150)
    lift(box, 150)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '5' } })
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' })
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('steps by its notch at the keyboard, ten with Shift, and goes to its ends', () => {
    const { slider, onChange, onGestureStart, onGestureEnd } = drawn()
    const key = (name: string, shiftKey = false) => {
      fireEvent.keyDown(slider, { key: name, shiftKey })
      fireEvent.keyUp(slider, { key: name, shiftKey })
      return onChange.mock.lastCall?.[0]
    }

    expect(key('ArrowRight')).toBe(41)
    expect(key('ArrowUp')).toBe(41)
    expect(key('ArrowLeft')).toBe(39)
    expect(key('ArrowDown')).toBe(39)
    expect(key('ArrowRight', true)).toBe(50)
    expect(key('Home')).toBe(0)
    expect(key('End')).toBe(200)
    expect(onGestureStart).toHaveBeenCalledTimes(7)
    expect(onGestureEnd).toHaveBeenCalledTimes(7)
  })

  it('greyed, says why and takes no drag, no key, no typing', () => {
    const { box, slider, onChange, onGestureStart } = drawn({
      disabled: true,
      hint: { 'data-tooltip-content': WHY },
    })

    expect(slider.closest('[aria-disabled="true"]')?.getAttribute('data-tooltip-content')).toBe(WHY)
    press(box, 150)
    move(box, 250)
    lift(box, 250)
    press(box, 150)
    lift(box, 150)
    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    fireEvent.keyDown(slider, { key: 'Enter' })

    expect(onChange).not.toHaveBeenCalled()
    expect(onGestureStart).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  // The rounded number is what the eye reads; a screen reader has no tooltip to hover for the rest.
  it('tells a screen reader the whole value where the box shows it rounded', () => {
    const { slider } = drawn({ value: 0.5235987755982988, min: 0, max: 1, step: 0 })

    expect(slider.textContent).toBe('0,52')
    expect(slider.getAttribute('aria-valuetext')).toBe('0,5235987755982988')
  })

  it('reads « — » and draws no fill for several values at once', () => {
    const { box, slider } = drawn({ mixed: true })

    expect(box.textContent).toBe('—')
    expect(fillOf(box)).toBeNull()
    expect(slider.hasAttribute('aria-valuenow')).toBe(false)
    expect(slider.getAttribute('aria-valuetext')).toBe('Valeurs multiples')
  })

  it('right to left, grows from the start edge: the right, at the pointer and at the arrows', () => {
    const onChange = vi.fn()
    render(
      <div style={{ direction: 'rtl' }}>
        <SliderField label="Échelle" value={40} min={0} max={200} step={1} onChange={onChange} />
      </div>,
    )
    const slider = screen.getByRole('slider')
    const box = boxOf(slider)

    press(box, 280)
    move(box, 250)
    expect(onChange).toHaveBeenLastCalledWith(50)
    lift(box, 250)
    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    expect(onChange).toHaveBeenLastCalledWith(41)
  })
})

describe('a range row', () => {
  function range() {
    const onChange = vi.fn()
    render(
      <RangeField
        label="Pente"
        value={{ min: 50, max: 150 }}
        min={0}
        max={200}
        step={1}
        fromLabel="De"
        toLabel="À"
        onChange={onChange}
      />,
    )
    const [from, to] = screen.getAllByRole('slider')
    if (!from || !to) throw new Error('two ends')
    return { from, to, box: boxOf(from), onChange }
  }

  // With a coarse notch, the first 4 px past the meeting point rounds back onto it: the end chosen
  // then must be the one on the side the pointer went, or a drag down holds the upper end still.
  it('parts ends that meet by the side the pointer goes, though the value rounds back', () => {
    const onChange = vi.fn()
    render(
      <RangeField
        label="Pente"
        value={{ min: 0.5, max: 0.5 }}
        min={0}
        max={1}
        step={0.1}
        fromLabel="De"
        toLabel="À"
        onChange={onChange}
      />,
    )
    const [from] = screen.getAllByRole('slider')
    if (!from) throw new Error('two ends')
    const box = boxOf(from)

    press(box, 200)
    move(box, 195)
    move(box, 160)
    expect(onChange).toHaveBeenLastCalledWith({ min: 0.3, max: 0.5 })
  })

  it('holds both ends in one box, the fill between them', () => {
    const { from, to, box } = range()

    expect(to.closest('[data-slider-box]')).toBe(box)
    expect(box.textContent).toBe('50150')
    expect(fillOf(box)?.style.insetInlineStart).toBe('25%')
    expect(fillOf(box)?.style.inlineSize).toBe('50%')
    expect(from.getAttribute('aria-label')).toBe('De')
    expect(to.getAttribute('aria-valuenow')).toBe('150')
  })

  it('moves the end nearest the pointer, never past the other', () => {
    const { box, to, onChange } = range()

    press(box, 260)
    move(box, 270)
    expect(onChange).toHaveBeenLastCalledWith({ min: 50, max: 170 })
    lift(box, 270)

    press(box, 130)
    move(box, 140)
    move(box, 290)
    expect(onChange).toHaveBeenLastCalledWith({ min: 150, max: 150 })
    lift(box, 290)

    fireEvent.keyDown(to, { key: 'ArrowLeft' })
    expect(onChange).toHaveBeenLastCalledWith({ min: 50, max: 149 })
  })
})
